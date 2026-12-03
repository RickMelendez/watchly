import json
import os

import stripe
from flask import request
from flask_restx import Namespace, Resource

from app import db
from app.models import User, Website
from app.plans import FREE, TRIAL_DAYS, monitor_limit, plan_for_price
from app.routes.auth import token_required

billing_ns = Namespace("billing", description="Stripe Billing")

stripe.api_key = os.getenv("STRIPE_SECRET_KEY", "")

FRONTEND_URL = os.getenv("FRONTEND_URL", "http://localhost:3000").split(",")[0].strip().rstrip("/")

# A subscription in any other state has lapsed. past_due keeps the plan while Stripe retries the card.
PAYING_STATUSES = ("active", "trialing", "past_due")


@billing_ns.route("/plan")
class CurrentPlan(Resource):
    @token_required
    def get(self, current_user):
        """The account's plan and how many monitors it uses of its limit"""
        return {
            "plan": current_user.plan or FREE,
            "monitor_limit": monitor_limit(current_user),
            "monitors_used": Website.query.filter_by(user_id=current_user.id).count(),
            "can_manage_billing": bool(current_user.stripe_customer_id),
        }, 200


@billing_ns.route("/create-checkout-session")
class CreateCheckoutSession(Resource):
    @token_required
    def post(self, current_user):
        """Create a Stripe Checkout session for a subscription"""
        if not stripe.api_key:
            return {"error": "Stripe is not configured"}, 503

        price_id = (request.get_json() or {}).get("price_id", "")
        plan = plan_for_price(price_id)
        if not plan:
            return {"error": "Invalid price_id"}, 400

        customer = (
            {"customer": current_user.stripe_customer_id}
            if current_user.stripe_customer_id
            else {"customer_email": current_user.email}
        )
        subscription_data = {"metadata": {"user_id": str(current_user.id)}}
        if plan in TRIAL_DAYS:
            subscription_data["trial_period_days"] = TRIAL_DAYS[plan]

        try:
            session = stripe.checkout.Session.create(
                mode="subscription",
                line_items=[{"price": price_id, "quantity": 1}],
                client_reference_id=str(current_user.id),
                metadata={"plan": plan},
                subscription_data=subscription_data,
                success_url=f"{FRONTEND_URL}/#/dashboard/billing?checkout=success",
                cancel_url=f"{FRONTEND_URL}/#/pricing",
                **customer,
            )
            return {"url": session.url}, 200
        except stripe.error.StripeError:
            return {"error": "Payment provider error"}, 502


@billing_ns.route("/portal")
class BillingPortal(Resource):
    @token_required
    def post(self, current_user):
        """Open the Stripe Customer Portal for the signed-in account's own subscription"""
        if not stripe.api_key:
            return {"error": "Stripe is not configured"}, 503
        if not current_user.stripe_customer_id:
            return {"error": "This account has no billing history yet"}, 400

        try:
            session = stripe.billing_portal.Session.create(
                customer=current_user.stripe_customer_id,
                return_url=f"{FRONTEND_URL}/#/dashboard/billing",
            )
            return {"url": session.url}, 200
        except stripe.error.StripeError:
            return {"error": "Payment provider error"}, 502


@billing_ns.route("/webhook")
class StripeWebhook(Resource):
    def post(self):
        """Stripe calls this when a checkout finishes or a subscription changes; it is the only thing that sets a plan"""
        signing_secret = os.getenv("STRIPE_WEBHOOK_SECRET", "")
        if not signing_secret:
            return {"error": "Webhook is not configured"}, 503

        payload = request.get_data()
        try:
            stripe.Webhook.construct_event(payload, request.headers.get("Stripe-Signature", ""), signing_secret)
        except (ValueError, stripe.error.SignatureVerificationError):
            return {"error": "Invalid signature"}, 400

        # Verified above; plain JSON keeps the handlers independent of the stripe library's object types.
        event = json.loads(payload)
        handler = EVENT_HANDLERS.get(event.get("type"))
        if handler:
            handler(event["data"]["object"])
            db.session.commit()
        return {"received": True}, 200


def _checkout_completed(session):
    user_id = _as_int(session.get("client_reference_id"))
    user = db.session.get(User, user_id) if user_id else None
    if user is None:
        return
    user.stripe_customer_id = session.get("customer") or user.stripe_customer_id
    user.stripe_subscription_id = session.get("subscription")
    user.plan = (session.get("metadata") or {}).get("plan") or user.plan


def _subscription_changed(subscription):
    user = User.query.filter_by(stripe_customer_id=subscription.get("customer")).first()
    if user is None:
        return
    if subscription.get("status") not in PAYING_STATUSES:
        _downgrade(user)
        return
    items = (subscription.get("items") or {}).get("data") or []
    plan = plan_for_price(items[0]["price"]["id"]) if items else None
    if plan:
        user.plan = plan
        user.stripe_subscription_id = subscription.get("id")


def _subscription_deleted(subscription):
    user = User.query.filter_by(stripe_customer_id=subscription.get("customer")).first()
    if user is not None:
        _downgrade(user)


def _downgrade(user):
    # Monitors over the Free limit keep running; the limit only stops new ones.
    user.plan = FREE
    user.stripe_subscription_id = None


def _as_int(value):
    try:
        return int(value)
    except (TypeError, ValueError):
        return None


EVENT_HANDLERS = {
    "checkout.session.completed": _checkout_completed,
    "customer.subscription.created": _subscription_changed,
    "customer.subscription.updated": _subscription_changed,
    "customer.subscription.deleted": _subscription_deleted,
}

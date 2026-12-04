"""Stripe webhooks set the account's plan, and the plan caps how many monitors it can add."""
import hashlib
import hmac
import json
import time
import uuid

import pytest

from app import create_app, db
from app.models import User, Website

SIGNING_VALUE = "test-webhook-signing-value"
WRONG_SIGNING_VALUE = "not-the-signing-value"
PRICE_STARTER = "price_starter_test"
PRICE_PRO = "price_pro_test"
PLACEHOLDER_KEY = "placeholder-for-tests"


@pytest.fixture
def app(tmp_path, monkeypatch):
    monkeypatch.setenv("DATABASE_URL", "sqlite:///%s" % (tmp_path / "billing.db"))
    monkeypatch.setenv("STRIPE_WEBHOOK_SECRET", SIGNING_VALUE)
    monkeypatch.setenv("STRIPE_PRICE_STARTER", PRICE_STARTER)
    monkeypatch.setenv("STRIPE_PRICE_PRO", PRICE_PRO)
    monkeypatch.delenv("WATCHLY_OWNER_EMAIL", raising=False)
    app = create_app()
    with app.app_context():
        db.create_all()
    return app


@pytest.fixture
def client(app):
    with app.test_client() as test_client:
        yield test_client


def _signup(client, app):
    email = "bill-%s@example.test" % uuid.uuid4().hex[:8]
    login = {"email": email, "password": uuid.uuid4().hex}
    client.post("/auth/register", json={"name": "Bill", **login})
    access = client.post("/auth/login", json=login).get_json()["access_token"]
    with app.app_context():
        user_id = User.query.filter_by(email=email).first().id
    return user_id, {"Authorization": "Bearer " + access}


def _send(client, event, signing=SIGNING_VALUE):
    payload = json.dumps(event)
    stamp = int(time.time())
    signature = hmac.new(signing.encode(), ("%d.%s" % (stamp, payload)).encode(), hashlib.sha256).hexdigest()
    return client.post("/billing/webhook", data=payload, content_type="application/json",
                       headers={"Stripe-Signature": "t=%d,v1=%s" % (stamp, signature)})


def _checkout_completed(user_id, plan="pro"):
    return {"id": "evt_1", "type": "checkout.session.completed", "data": {"object": {
        "client_reference_id": str(user_id), "customer": "cus_123", "subscription": "sub_123",
        "metadata": {"plan": plan}}}}


def _subscription(event_type, status, price=PRICE_PRO):
    return {"id": "evt_2", "type": event_type, "data": {"object": {
        "id": "sub_123", "customer": "cus_123", "status": status,
        "items": {"data": [{"price": {"id": price}}]}}}}


def _plan(client, auth):
    return client.get("/billing/plan", headers=auth).get_json()


def _add_monitors(client, auth, count):
    return [client.post("/websites/add", headers=auth,
                        json={"url": "https://example.com/%d" % i, "name": "site %d" % i, "frequency": 60})
            for i in range(count)]


def test_should_start_new_accounts_on_the_free_plan(client, app):
    _, auth = _signup(client, app)

    assert _plan(client, auth)["plan"] == "free"


def test_should_upgrade_the_account_when_checkout_completes(client, app):
    user_id, auth = _signup(client, app)

    _send(client, _checkout_completed(user_id))

    assert _plan(client, auth)["plan"] == "pro"


def test_should_reject_a_webhook_with_a_bad_signature(client, app):
    user_id, _ = _signup(client, app)

    response = _send(client, _checkout_completed(user_id), signing=WRONG_SIGNING_VALUE)

    assert response.status_code == 400


def test_should_not_change_the_plan_when_the_signature_is_bad(client, app):
    user_id, auth = _signup(client, app)

    _send(client, _checkout_completed(user_id), signing=WRONG_SIGNING_VALUE)

    assert _plan(client, auth)["plan"] == "free"


def test_should_follow_a_price_change_on_the_subscription(client, app):
    user_id, auth = _signup(client, app)
    _send(client, _checkout_completed(user_id))

    _send(client, _subscription("customer.subscription.updated", "active", price=PRICE_STARTER))

    assert _plan(client, auth)["plan"] == "starter"


def test_should_return_to_free_when_the_subscription_is_deleted(client, app):
    user_id, auth = _signup(client, app)
    _send(client, _checkout_completed(user_id))

    _send(client, _subscription("customer.subscription.deleted", "canceled"))

    assert _plan(client, auth)["plan"] == "free"


def test_should_keep_the_plan_while_a_payment_is_past_due(client, app):
    user_id, auth = _signup(client, app)
    _send(client, _checkout_completed(user_id))

    _send(client, _subscription("customer.subscription.updated", "past_due"))

    assert _plan(client, auth)["plan"] == "pro"


def test_should_block_a_fourth_monitor_on_the_free_plan(client, app):
    _, auth = _signup(client, app)

    responses = _add_monitors(client, auth, 4)

    assert [r.status_code for r in responses] == [201, 201, 201, 403]


def test_should_apply_the_limit_to_the_other_create_route(client, app):
    _, auth = _signup(client, app)
    _add_monitors(client, auth, 3)

    response = client.post("/websites/", headers=auth,
                           json={"url": "https://example.com/x", "name": "x", "frequency": 60})

    assert response.status_code == 403


def test_should_allow_more_monitors_after_upgrading(client, app):
    user_id, auth = _signup(client, app)
    _send(client, _checkout_completed(user_id, plan="starter"))

    responses = _add_monitors(client, auth, 5)

    assert all(r.status_code == 201 for r in responses)


def test_should_report_monitors_used_against_the_limit(client, app):
    _, auth = _signup(client, app)
    _add_monitors(client, auth, 2)

    plan = _plan(client, auth)

    assert (plan["monitors_used"], plan["monitor_limit"]) == (2, 3)


def test_should_refuse_the_portal_for_an_account_that_never_paid(client, app, monkeypatch):
    monkeypatch.setattr("stripe.api_key", PLACEHOLDER_KEY)
    _, auth = _signup(client, app)

    response = client.post("/billing/portal", headers=auth, json={"customer_id": "cus_someone_else"})

    assert response.status_code == 400


def test_should_reject_checkout_for_a_price_watchly_does_not_sell(client, app, monkeypatch):
    monkeypatch.setattr("stripe.api_key", PLACEHOLDER_KEY)
    _, auth = _signup(client, app)

    response = client.post("/billing/create-checkout-session", headers=auth, json={"price_id": "price_unknown"})

    assert response.status_code == 400


def test_should_leave_existing_monitors_alone_when_over_the_limit(client, app):
    user_id, auth = _signup(client, app)
    _send(client, _checkout_completed(user_id, plan="starter"))
    _add_monitors(client, auth, 5)

    _send(client, _subscription("customer.subscription.deleted", "canceled"))

    with app.app_context():
        assert Website.query.filter_by(user_id=user_id).count() == 5

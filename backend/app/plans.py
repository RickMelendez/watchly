"""What each plan allows, and which Stripe price sells it.

Prices live in Stripe; the backend only knows their ids, from STRIPE_PRICE_<PLAN> environment
variables, so the same code serves test and live mode.
"""
import os

FREE = "free"

# None means no limit.
MONITOR_LIMITS = {FREE: 3, "starter": 5, "pro": 50, "business": None}

PAID_PLANS = ("starter", "pro", "business")

# Pro and Business are advertised with a 14-day trial; Starter is billed from day one.
TRIAL_DAYS = {"pro": 14, "business": 14}


def price_for(plan):
    return os.getenv("STRIPE_PRICE_%s" % plan.upper(), "").strip() or None


def plan_for_price(price_id):
    """The plan a Stripe price sells, or None when Watchly does not sell that price."""
    if not price_id:
        return None
    return next((plan for plan in PAID_PLANS if price_for(plan) == price_id), None)


def monitor_limit(user):
    # The owner's own account watches Watchly itself and is never capped.
    owner = os.getenv("WATCHLY_OWNER_EMAIL", "").strip().lower()
    if owner and user.email.lower() == owner:
        return None
    return MONITOR_LIMITS.get(user.plan or FREE, MONITOR_LIMITS[FREE])

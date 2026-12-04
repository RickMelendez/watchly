import React, { useState, useEffect, useCallback } from "react";
import { Link, useLocation } from "react-router-dom";

import DashboardLayout from "./DashboardLayout";
import { Badge, Card } from "./dashboard/kit";
import { getBillingPlan, openBillingPortal } from "../services/api";
import "./billing.css";

const PLAN_NAMES = { free: "Free", starter: "Starter", pro: "Pro", business: "Business" };
// Stripe confirms a payment through a webhook a few seconds after checkout, so the page asks again until it lands.
const CONFIRM_POLL_MS = 3000;
const CONFIRM_POLL_TRIES = 10;

export default function BillingPage() {
  const cameFromCheckout = new URLSearchParams(useLocation().search).get("checkout") === "success";
  const [plan, setPlan] = useState(null);
  const [error, setError] = useState("");
  const [isOpeningPortal, setIsOpeningPortal] = useState(false);

  const loadPlan = useCallback(async () => {
    try {
      const { data } = await getBillingPlan();
      setPlan(data);
      setError("");
      return data;
    } catch {
      setError("We couldn’t load your plan. Try again in a moment.");
      return null;
    }
  }, []);

  useEffect(() => {
    let tries = 0;
    let timer;
    const poll = async () => {
      const data = await loadPlan();
      tries += 1;
      if (cameFromCheckout && data?.plan === "free" && tries < CONFIRM_POLL_TRIES) {
        timer = setTimeout(poll, CONFIRM_POLL_MS);
      }
    };
    poll();
    return () => clearTimeout(timer);
  }, [loadPlan, cameFromCheckout]);

  const handleManageBilling = async () => {
    setIsOpeningPortal(true);
    try {
      const { data } = await openBillingPortal();
      window.location.href = data.url;
    } catch {
      setError("We couldn’t open the billing portal. Try again in a moment.");
      setIsOpeningPortal(false);
    }
  };

  const isWaitingForPayment = cameFromCheckout && plan?.plan === "free";

  return (
    <DashboardLayout pageTitle="Billing" subtitle="Your plan, monitor usage and invoices">
      {cameFromCheckout && (
        <p className="billing__banner" role="status">
          {isWaitingForPayment
            ? "Thanks. Stripe is confirming your payment; your plan updates here in a few seconds."
            : "Thanks. Your plan is active."}
        </p>
      )}
      {error && <p className="kit-error" role="alert">{error}</p>}

      {plan && (
        <Card title="Current plan" className="billing"
              actions={<Badge tone={plan.plan === "free" ? "neutral" : "up"}>{plan.plan === "free" ? "Free" : "Active"}</Badge>}>
          <div>
            <div className="billing__plan">
              <div>
                <div className="billing__name">{PLAN_NAMES[plan.plan] || plan.plan}</div>
                <div className="kit-muted billing__usage-text">{usageText(plan)}</div>
              </div>
              <div className="billing__actions">
                {plan.can_manage_billing && (
                  <button type="button" className="btn btn--secondary" onClick={handleManageBilling} disabled={isOpeningPortal}>
                    {isOpeningPortal ? "Opening…" : "Manage billing"}
                  </button>
                )}
                {plan.plan !== "business" && (
                  <Link className="btn btn--primary" to="/pricing">
                    {plan.plan === "free" ? "Upgrade" : "Change plan"}
                  </Link>
                )}
              </div>
            </div>
            {plan.monitor_limit !== null && <Usage used={plan.monitors_used} limit={plan.monitor_limit} />}
            {plan.monitor_limit !== null && plan.monitors_used > plan.monitor_limit && (
              <p className="billing__note">
                You have more monitors than this plan includes. They all keep running; to add a new one, remove
                some or upgrade.
              </p>
            )}
            {plan.can_manage_billing && (
              <p className="billing__note">Change your card, download invoices or cancel from <strong>Manage billing</strong>.</p>
            )}
          </div>
        </Card>
      )}
    </DashboardLayout>
  );
}

function usageText({ monitors_used: used, monitor_limit: limit }) {
  if (limit === null) return `${used} monitors, no limit`;
  return `${used} of ${limit} monitors used`;
}

function Usage({ used, limit }) {
  const share = Math.min(used / limit, 1);
  return (
    <div className="billing__usage" role="meter" aria-valuemin={0} aria-valuemax={limit} aria-valuenow={used}
         aria-label="Monitors used">
      <div className={`billing__usage-fill${used >= limit ? " billing__usage-fill--full" : ""}`}
           style={{ width: `${share * 100}%` }} />
    </div>
  );
}

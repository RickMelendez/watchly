import { useState } from "react";
import { Link } from "react-router-dom";
import { PLANS, SALES_EMAIL_URL } from "../../data/plans";

const PREVIEW_FEATURES = 4;

export default function PlanPicker() {
  const [selectedId, setSelectedId] = useState("pro");
  const plan = PLANS.find(({ id }) => id === selectedId);

  return (
    <div className="plan-picker">
      <div className="plan-picker__names" role="tablist" aria-label="Plans">
        {PLANS.map(({ id, name }) => (
          <button
            key={id}
            role="tab"
            aria-selected={id === selectedId}
            className={id === selectedId ? "is-selected" : undefined}
            onClick={() => setSelectedId(id)}
          >
            {name}
          </button>
        ))}
      </div>

      <div className="plan-picker__stage" role="tabpanel">
        <p className="plan-picker__price">
          <span>{plan.priceLabel}</span>
          {plan.period && <small>per month</small>}
        </p>
        <p>{plan.description}</p>
        <ul>
          {plan.features.slice(0, PREVIEW_FEATURES).map((feature) => <li key={feature}>{feature}</li>)}
        </ul>
        {plan.contactSales
          ? <a className="site-btn" href={SALES_EMAIL_URL}>{plan.cta}</a>
          : <Link className="site-btn" to="/register">{plan.cta}</Link>}
        <Link className="plan-picker__all" to="/pricing">Compare every plan</Link>
      </div>
    </div>
  );
}

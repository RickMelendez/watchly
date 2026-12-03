import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { startCheckout } from "../services/api";
import { FREE_PLAN, PLANS, SALES_EMAIL_URL } from "../data/plans";
import SiteNav from "./site/SiteNav";
import SiteFooter from "./site/SiteFooter";
import SignalGrid from "./auth/SignalGrid";
import "./landing/pricing.css";

export default function PricingPage() {
  const navigate = useNavigate();
  const [loadingPlanId, setLoadingPlanId] = useState(null);
  const [error, setError] = useState("");

  const handleSubscribe = async (plan) => {
    if (plan.contactSales) {
      window.location.href = SALES_EMAIL_URL;
      return;
    }

    const token = localStorage.getItem("token");
    if (!plan.stripePriceId || !token) {
      navigate("/login");
      return;
    }

    setLoadingPlanId(plan.id);
    setError("");
    try {
      const { data } = await startCheckout(plan.stripePriceId);
      if (data.url) window.location.href = data.url;
    } catch {
      setError("We couldn’t start checkout. Try again in a moment.");
    } finally {
      setLoadingPlanId(null);
    }
  };

  return (
    <div className="site pricing">
      <header className="pricing__header">
        <SignalGrid className="pricing__grid" />
        <SiteNav active="/pricing" />
        <div className="pricing__intro site-wrap">
          <h1>Pay for what<br />you watch.</h1>
          <p>Every plan includes SSL monitoring, API access and a public status page. Cancel whenever you like.</p>
        </div>
      </header>

      <main className="site-wrap">
        {error && <p className="pricing__error" role="alert">{error}</p>}

        <section className="pricing__free">
          <div>
            <h2>{FREE_PLAN.name}</h2>
            <p>{FREE_PLAN.summary}</p>
          </div>
          <Link className="site-btn site-btn--ghost" to="/register">{FREE_PLAN.cta}</Link>
        </section>

        <div className="pricing__plans">
          {PLANS.map((plan) => (
            <article key={plan.id} className={`plan${plan.highlighted ? " plan--highlighted" : ""}`}>
              <h2>{plan.name}</h2>
              <p className="plan__price">
                <span>{plan.priceLabel}</span>
                {plan.period && <small>{plan.period}</small>}
              </p>
              <p className="plan__description">{plan.description}</p>
              <button
                type="button"
                className={`site-btn ${plan.highlighted ? "site-btn--ink" : "site-btn--ghost"}`}
                disabled={loadingPlanId === plan.id}
                onClick={() => handleSubscribe(plan)}
              >
                {loadingPlanId === plan.id ? "Opening checkout…" : plan.cta}
              </button>
              <ul>
                {plan.features.map((feature) => <li key={feature}>{feature}</li>)}
              </ul>
            </article>
          ))}
        </div>

        <p className="pricing__note">
          Pro and Business start with a 14-day free trial. Every plan cancels from your billing page.
        </p>
      </main>

      <SiteFooter />
    </div>
  );
}

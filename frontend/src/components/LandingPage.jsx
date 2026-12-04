import { Link } from "react-router-dom";
import { ArrowRight, Minus, Plus } from "lucide-react";
import SiteNav from "./site/SiteNav";
import SiteFooter from "./site/SiteFooter";
import SignalGrid from "./auth/SignalGrid";
import EventFeed from "./auth/EventFeed";
import HeroMonitorCard from "./landing/HeroMonitorCard";
import AlertSwitches from "./landing/AlertSwitches";
import PlanPicker from "./landing/PlanPicker";
import AddMonitorForm from "./landing/AddMonitorForm";
import "./landing/landing.css";

const FAQ_ITEMS = [
  {
    question: "What is Watchly?",
    answer: "Watchly is a real-time monitoring platform that tracks your website uptime, performance metrics, CI/CD pipelines and security events, and alerts you when something goes wrong.",
  },
  {
    question: "How do I set up alerts?",
    answer: "After adding a website to your dashboard, open its settings and set alert thresholds for downtime or slow response times.",
  },
  {
    question: "Is there an API?",
    answer: "Yes. Watchly has a REST API, so you can bring monitoring data into your own tools and workflows.",
  },
  {
    question: "How fast are the checks?",
    answer: "Checks run every minute by default. You can set each website anywhere from every 30 seconds to once an hour.",
  },
];

const UPTIME_CELLS = 60;
const DOWN_CELL = 41;

const STEPS = [
  { title: "Paste a URL", tone: "surface" },
  { title: "We check it every 30 seconds", tone: "soft" },
  { title: "Something breaks", tone: "accent" },
  { title: "You hear first", tone: "ink" },
];

// Response times for the speed panel: steady, then a slow climb at the end.
const SPEED_POINTS = Array.from({ length: 40 }, (_, i) => {
  const value = i < 32 ? 150 + 18 * Math.sin(i / 3) + ((i * 37) % 11) : 170 + (i - 31) * 34;
  return [i * 10, 120 - (value / 500) * 120];
});

const toPath = (points) => points.map(([x, y], i) => `${i ? "L" : "M"}${x} ${y.toFixed(1)}`).join(" ");

function StepCard({ index }) {
  if (index === 0) {
    return (
      <div className="mini-card">
        <span className="mini-card__input">https://yoursite.com</span>
        <span className="site-btn site-btn--ink site-btn--small">Add monitor</span>
      </div>
    );
  }
  if (index === 1) {
    return (
      <div className="mini-card">
        <span className="status status--up">Up</span>
        <strong>yoursite.com</strong>
        <small>200 OK · 142 ms · checked 4 s ago</small>
      </div>
    );
  }
  if (index === 2) {
    return (
      <div className="mini-card">
        <span className="status status--down">Down</span>
        <strong>checkout.yoursite.com</strong>
        <small>503 Service Unavailable · 2 failed checks</small>
      </div>
    );
  }
  return (
    <div className="mini-card">
      <small className="mini-card__alert">Watchly alert · now</small>
      <strong>checkout.yoursite.com is down. It stopped answering at 14:07.</strong>
    </div>
  );
}

export default function LandingPage() {
  return (
    <div className="site landing">
      <section className="hero">
        <SignalGrid className="hero__grid" />
        <SiteNav />
        <div className="hero__body site-wrap">
          <div className="hero__copy">
            <h1>See trouble before your users do.</h1>
            <p>
              Watchly checks your sites, APIs and pipelines every 30 seconds, and puts downtime,
              slow pages and security threats in one feed.
            </p>
            <div className="hero__actions">
              <Link to="/register" className="site-btn">Start monitoring free <ArrowRight size={18} /></Link>
              <Link to="/docs" className="site-btn site-btn--ghost">Read the docs</Link>
            </div>
          </div>
          <HeroMonitorCard />
        </div>
      </section>

      <section className="signals site-wrap" id="features">
        <h2>Uptime, speed and security.<br />One feed.</h2>
        <div className="signals__grid">
          <article className="signal">
            <div className="signal__visual">
              <div className="uptime-strip" aria-hidden="true">
                {Array.from({ length: UPTIME_CELLS }, (_, i) => (
                  <i key={i} className={i === DOWN_CELL ? "is-down" : undefined} />
                ))}
              </div>
              <p className="signal__caption"><span className="status status--up">Up</span> api.yoursite.com · 99.98% this month</p>
            </div>
            <h3>Know the minute it goes down.</h3>
            <p>Every site, API and server checked from outside your network, around the clock.</p>
          </article>
          <article className="signal">
            <div className="signal__visual">
              <svg className="speed-chart" viewBox="0 0 390 120" preserveAspectRatio="none" aria-hidden="true">
                <line x1="0" x2="390" y1="60" y2="60" />
                <path d={toPath(SPEED_POINTS.slice(0, 32))} />
                <path className="is-slow" d={toPath(SPEED_POINTS.slice(31))} />
              </svg>
              <p className="signal__caption"><span className="status status--slow">Slow</span> checkout slowed to 1.2 s at 14:02</p>
            </div>
            <h3>Catch the slow page before the outage.</h3>
            <p>Response times for every check, so a creeping slowdown shows up while it is still small.</p>
          </article>
          <article className="signal">
            <div className="signal__visual signal__visual--feed">
              <EventFeed />
            </div>
            <h3>See who is knocking.</h3>
            <p>Failed logins, expiring certificates and odd traffic land in the same feed as your uptime.</p>
          </article>
        </div>
      </section>

      <section className="steps">
        <h2 className="site-wrap">From a URL to a<br />wake-up call.</h2>
        <ol className="steps__fields">
          {STEPS.map(({ title, tone }, index) => (
            <li key={title} className={`step step--${tone}`}>
              <span className="step__number">{index + 1}</span>
              <h3>{title}</h3>
              <StepCard index={index} />
            </li>
          ))}
        </ol>
      </section>

      <section className="alerts">
        <div className="site-wrap alerts__head">
          <h2>Tell it how loud to be.</h2>
          <p>Every alert is a sentence you can switch on or off.</p>
        </div>
        <AlertSwitches />
      </section>

      <section className="pricing-preview site-wrap">
        <h2>Pick a plan</h2>
        <PlanPicker />
      </section>

      <section className="faq site-wrap">
        <div className="faq__head">
          <h2>Before<br />you ask.</h2>
          <p>Something else? Write to hello@watchly.io and a person answers.</p>
        </div>
        <div className="faq__tiles">
          {FAQ_ITEMS.map(({ question, answer }, index) => (
            <details key={question} className="faq__tile" open={index === 0}>
              <summary>
                {question}
                <Plus className="faq__open" size={22} aria-hidden="true" />
                <Minus className="faq__close" size={22} aria-hidden="true" />
              </summary>
              <p>{answer}</p>
            </details>
          ))}
        </div>
      </section>

      <section className="cta site-wrap">
        <h2>Your first monitor<br />is one URL away.</h2>
        <AddMonitorForm />
      </section>

      <SiteFooter />
    </div>
  );
}

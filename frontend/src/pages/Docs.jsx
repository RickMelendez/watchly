import { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import WatchlyMark from "../components/site/WatchlyMark";
import "./docs.css";

// Each page is data; the block renderers below turn it into markup.
const PAGES = [
  {
    id: "overview",
    label: "Overview",
    title: "Watchly overview",
    intro: "Watchly is a monitoring platform for developers. It shows your websites, infrastructure, deployments and security events in one dashboard, in real time.",
    blocks: [
      {
        type: "cards",
        items: [
          ["Uptime monitoring", "Track response times and availability across all your websites."],
          ["Instant alerts", "Get an alert the moment a service slows down or goes offline."],
          ["Pipeline tracking", "Follow CI/CD pipelines and deployment status in real time."],
          ["Security monitoring", "Spot threats, expiring SSL certificates and suspicious access."],
          ["Log explorer", "Search and filter logs across all your services."],
          ["Analytics", "30-day performance trends, uptime percentages and response benchmarks."],
        ],
      },
    ],
  },
  {
    id: "getting-started",
    label: "Getting started",
    title: "Getting started",
    intro: "Getting up and running with Watchly takes less than two minutes.",
    blocks: [
      {
        type: "steps",
        items: [
          ["Create an account", "Sign up on the login page. Authentication uses JWT tokens, with no third-party OAuth required."],
          ["Add your first website", "Open Websites in the dashboard sidebar, select Add website, enter the URL and a friendly name, then save."],
          ["Configure alerts", "On the Alerts page, set thresholds for response time and downtime. The monitoring engine triggers alerts automatically."],
          ["Explore the dashboard", "The main dashboard shows live uptime status, recent incidents and system health across all monitored services."],
        ],
      },
    ],
  },
  {
    id: "websites",
    label: "Website monitoring",
    title: "Website monitoring",
    intro: "Watchly checks your websites at configurable intervals and records the HTTP status code and response time of every check.",
    blocks: [
      {
        type: "table",
        head: ["Field", "Description"],
        rows: [
          ["Name", "Friendly label for the website, for example Production API"],
          ["URL", "The full URL to monitor, including the protocol (https://)"],
          ["Check interval", "How often Watchly checks the URL (default: 1 minute, shortest: 30 seconds)"],
          ["Status", "Current state: Online, Offline or Degraded"],
          ["Response time", "Last recorded HTTP response time in milliseconds"],
          ["Uptime %", "Rolling percentage of successful checks over 30 days"],
        ],
      },
    ],
  },
  {
    id: "alerts",
    label: "Alerts and incidents",
    title: "Alerts and incidents",
    intro: "Watchly creates an alert automatically when a monitored service fails a check. Incidents group related alerts into one timeline.",
    blocks: [
      {
        type: "severity",
        items: [
          ["down", "Critical", "The site is down or returning 5xx errors. It needs attention now."],
          ["slow", "Warning", "Response time is over the threshold, or the site is slow on and off."],
          ["up", "Info", "Non-critical notices, configuration changes and recoveries."],
        ],
      },
      { type: "note", text: "Select Resolve on any alert to mark it as handled. Resolved alerts stay in the history for audits." },
    ],
  },
  {
    id: "pipelines",
    label: "CI/CD pipelines",
    title: "CI/CD pipelines",
    intro: "The Pipelines view tracks your CI/CD runs. Each entry shows its current stage, branch, duration and outcome.",
    blocks: [
      {
        type: "table",
        head: ["Status", "Meaning"],
        code: true,
        rows: [
          ["running", "The pipeline is running its stages"],
          ["success", "All stages finished without errors"],
          ["failed", "One or more stages exited with an error"],
          ["pending", "Queued, waiting for a runner"],
          ["cancelled", "Someone stopped the pipeline"],
        ],
      },
    ],
  },
  {
    id: "containers",
    label: "Containers",
    title: "Containers",
    intro: "The Containers page lists every registered container with its runtime status, CPU and memory use, and image details.",
    blocks: [
      { type: "note", text: "Running containers are healthy. Stopped containers and containers in an error state are highlighted so you see them first." },
    ],
  },
  {
    id: "deployments",
    label: "Deployments",
    title: "Deployments",
    intro: "Deployments record each release across your services: service name, version, environment, who deployed it and the outcome.",
    blocks: [
      { type: "note", text: "Filter by environment (production, staging, development) and status (success, failed, in progress) to find the release behind a regression." },
    ],
  },
  {
    id: "logs",
    label: "Log explorer",
    title: "Log explorer",
    intro: "The Log explorer lets you search and filter structured log entries across all services in real time.",
    blocks: [
      {
        type: "table",
        head: ["Level", "Use"],
        code: true,
        rows: [
          ["DEBUG", "Detailed output for development and troubleshooting"],
          ["INFO", "Normal events and state changes"],
          ["WARN", "Problems that didn’t break anything but need a look"],
          ["ERROR", "Failures that affected a request or process"],
        ],
      },
    ],
  },
  {
    id: "security",
    label: "Security",
    title: "Security",
    intro: "The Security page collects security events across your monitored infrastructure: failed logins, SSL certificate warnings and suspicious traffic.",
    blocks: [
      { type: "note", text: "Events are sorted by severity and source service. Critical events show up right away in the dashboard alert count." },
    ],
  },
  {
    id: "analytics",
    label: "Analytics",
    title: "Analytics",
    intro: "The Analytics page shows combined performance data for the last 30 days.",
    blocks: [
      {
        type: "table",
        head: ["Metric", "What it measures"],
        rows: [
          ["Total checks", "All uptime checks run across your websites"],
          ["Avg response time", "Mean HTTP response time across all checks in the period"],
          ["Uptime %", "Successful checks divided by total checks"],
          ["Total alerts", "Alerts triggered in the selected period"],
        ],
      },
    ],
  },
  {
    id: "api",
    label: "REST API",
    title: "REST API",
    intro: "Every dashboard feature is available through the REST API. All endpoints need a valid JWT in the Authorization header: Bearer <token>.",
    blocks: [
      { type: "code", label: "Base URL", text: "https://your-backend.domain.com/api", note: "Replace it with your backend’s deployment URL." },
      {
        type: "endpoints",
        items: [
          ["GET", "/websites", "List all monitored websites"],
          ["POST", "/websites", "Add a website to monitor"],
          ["DELETE", "/websites/:id", "Remove a website"],
          ["GET", "/alerts", "List all alerts"],
          ["PATCH", "/alerts/:id", "Update an alert’s status, for example to resolve it"],
          ["GET", "/logs", "Fetch log entries, with optional level and search filters"],
          ["POST", "/logs", "Write a log entry"],
          ["GET", "/analytics/summary", "Get the 30-day performance summary"],
          ["GET", "/metrics/:websiteId", "Get uptime metrics for one website"],
        ],
      },
    ],
  },
];

function Block({ block }) {
  switch (block.type) {
    case "cards":
      return (
        <div className="docs-cards">
          {block.items.map(([title, text]) => (
            <div key={title} className="docs-card"><strong>{title}</strong><p>{text}</p></div>
          ))}
        </div>
      );
    case "steps":
      return (
        <ol className="docs-steps">
          {block.items.map(([title, text]) => (
            <li key={title}><strong>{title}</strong><p>{text}</p></li>
          ))}
        </ol>
      );
    case "table":
      return (
        <table className="docs-table">
          <thead><tr>{block.head.map((cell) => <th key={cell}>{cell}</th>)}</tr></thead>
          <tbody>
            {block.rows.map(([key, value]) => (
              <tr key={key}><td>{block.code ? <code>{key}</code> : key}</td><td>{value}</td></tr>
            ))}
          </tbody>
        </table>
      );
    case "severity":
      return (
        <div className="docs-severity">
          {block.items.map(([tone, name, text]) => (
            <p key={name}><span className={`status status--${tone}`}>{name}</span>{text}</p>
          ))}
        </div>
      );
    case "endpoints":
      return (
        <ul className="docs-endpoints">
          {block.items.map(([method, path, text]) => (
            <li key={`${method} ${path}`}>
              <code className={`docs-method docs-method--${method.toLowerCase()}`}>{method}</code>
              <code>{path}</code>
              <span>{text}</span>
            </li>
          ))}
        </ul>
      );
    case "code":
      return (
        <div className="docs-code">
          <p>{block.label}</p>
          <pre><code>{block.text}</code></pre>
          {block.note && <small>{block.note}</small>}
        </div>
      );
    default:
      return <p className="docs-note">{block.text}</p>;
  }
}

export default function Docs() {
  const [activeId, setActiveId] = useState(PAGES[0].id);
  const activeIndex = PAGES.findIndex(({ id }) => id === activeId);
  const page = PAGES[activeIndex];
  const nextPage = PAGES[activeIndex + 1];

  const openPage = (id) => {
    setActiveId(id);
    window.scrollTo({ top: 0 });
  };

  return (
    <div className="site docs">
      <header className="docs-top">
        <Link to="/" className="site-logo"><WatchlyMark /> Watchly <span className="docs-top__tag">Docs</span></Link>
        <nav className="docs-top__links" aria-label="Main">
          <Link to="/pricing">Pricing</Link>
          <Link to="/login" className="site-btn site-btn--ink site-btn--small">Open dashboard</Link>
        </nav>
      </header>

      <div className="docs-body">
        <nav className="docs-side" aria-label="Documentation">
          {PAGES.map(({ id, label }) => (
            <button key={id} type="button" className={id === activeId ? "is-active" : undefined}
              aria-current={id === activeId ? "page" : undefined} onClick={() => openPage(id)}>
              {label}
            </button>
          ))}
        </nav>

        <main className="docs-article">
          <p className="docs-article__crumb">Docs / {page.label}</p>
          <h1>{page.title}</h1>
          <p className="docs-article__intro">{page.intro}</p>
          {page.blocks.map((block, index) => <Block key={index} block={block} />)}
          {nextPage && (
            <button type="button" className="docs-next" onClick={() => openPage(nextPage.id)}>
              <small>Next</small>
              <span>{nextPage.label} <ArrowRight size={18} /></span>
            </button>
          )}
        </main>
      </div>
    </div>
  );
}

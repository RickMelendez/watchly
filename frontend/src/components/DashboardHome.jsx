import React, { useState, useEffect, useCallback } from "react";
import { useNavigate } from "react-router-dom";

import { Activity, Bot, ChartLine, Globe, TriangleAlert } from "lucide-react";

import DashboardLayout from "./DashboardLayout";
import { Badge, Card, EmptyState, Kpi, KpiRow, Loading } from "./dashboard/kit";
import { getDashboardSummary } from "../services/api";
import "./overview.css";

const REFRESH_MS = 30000;
const MAX_INCIDENT_ROWS = 3;

const STATUS_LABEL = { up: "Up", down: "Down", slow: "Slow", pending: "Pending" };
const STATUS_TONE = { up: "up", down: "down", slow: "warn" };

function today() {
    return new Date().toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" });
}

// The backend stores naive UTC timestamps; without the Z the browser would read them as local time.
function toLocalTime(iso) {
    const date = new Date(/[zZ]|[+-]\d\d:\d\d$/.test(iso) ? iso : iso + "Z");
    return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export default function DashboardHome() {
    const navigate = useNavigate();
    const [summary, setSummary] = useState(null);
    const [loadError, setLoadError] = useState(false);

    const load = useCallback(async () => {
        try {
            const res = await getDashboardSummary();
            setSummary(res.data);
            setLoadError(false);
        } catch {
            setLoadError(true);
        }
    }, []);

    useEffect(() => {
        load();
        const interval = setInterval(load, REFRESH_MS);
        return () => clearInterval(interval);
    }, [load]);

    const layoutProps = {
        pageTitle: "Overview",
        subtitle: `${today()} · refreshes every 30 s`,
        alertCount: summary?.active_alerts || 0,
    };

    if (!summary) {
        return (
            <DashboardLayout {...layoutProps}>
                <Card>
                    {loadError ? (
                        <EmptyState icon={TriangleAlert} title="Could not reach the Watchly API"
                                    text="It can take a minute to wake up.">
                            <button className="btn btn--secondary" onClick={load}>Try again</button>
                        </EmptyState>
                    ) : <Loading text="Loading your monitors…" />}
                </Card>
            </DashboardLayout>
        );
    }

    const {
        websites_count: total = 0,
        active_alerts: openAlerts = 0,
        recent_alerts: alerts = [],
        website_statuses: sites = [],
        agent_incidents: agentIncidents = [],
    } = summary;
    const openIncidents = openAlerts + agentIncidents.length;
    const down = sites.filter((s) => s.status === "down");
    const slow = sites.filter((s) => s.status === "slow");
    const upCount = sites.filter((s) => s.status === "up" || s.status === "slow").length;
    const hasMonitors = total > 0;

    return (
        <DashboardLayout {...layoutProps}>
            {loadError && (
                <p className="kit-error">Showing the last data loaded. The API did not answer the latest refresh.</p>
            )}

            <KpiRow>
                <Kpi icon={Globe} label="Monitors up" value={hasMonitors ? `${upCount} of ${total}` : "0"}
                     note={monitorsHint(hasMonitors, down, slow)} tone={down.length ? "down" : undefined} />
                <Kpi icon={TriangleAlert} label="Open incidents" value={openIncidents}
                     note={incidentHint(alerts, agentIncidents)} tone={openIncidents ? "down" : undefined} />
            </KpiRow>

            <div className="kit-grid-2">
                <NeedsAttention sites={[...down, ...slow]} hasMonitors={hasMonitors} navigate={navigate} />

                {alerts.length ? (
                    <Card title="Active incident" icon={TriangleAlert} actions={<Badge tone="down">Down</Badge>}>
                        <div className="ov-incident">
                            <h3>{toHost(alerts[0].website_name)}</h3>
                            <p>{alerts[0].alert_type} since {toLocalTime(alerts[0].timestamp)}</p>
                            <ul>
                                {alerts.slice(0, MAX_INCIDENT_ROWS).map((a) => (
                                    <li key={a.id}>
                                        <span>{toLocalTime(a.timestamp)}</span>
                                        {toHost(a.website_name)}: {a.alert_type}
                                    </li>
                                ))}
                            </ul>
                            {agentIncidents.length > 0 && (
                                <p>Also {agentIncidents.length} agent{agentIncidents.length === 1 ? "" : "s"} failing.</p>
                            )}
                            <button className="btn btn--secondary" onClick={() => navigate("/dashboard/incidents")}>Open incident</button>
                        </div>
                    </Card>
                ) : agentIncidents.length ? (
                    <Card title="Active incident" icon={Bot} actions={<Badge tone="down">Failing</Badge>}>
                        <div className="ov-incident">
                            <h3>{agentIncidents[0].agent}</h3>
                            <p>{agentIncidents[0].project_name}: {agentIncidents[0].error_type || "run failed"} since {toLocalTime(agentIncidents[0].opened_at)}</p>
                            <ul>
                                {agentIncidents.slice(0, MAX_INCIDENT_ROWS).map((i) => (
                                    <li key={i.id}>
                                        <span>{toLocalTime(i.last_failure_at)}</span>
                                        {i.agent}: {i.failures} failed run{i.failures === 1 ? "" : "s"}
                                    </li>
                                ))}
                            </ul>
                            <button className="btn btn--secondary" onClick={() => navigate("/dashboard/agent-runs")}>Open agent runs</button>
                        </div>
                    </Card>
                ) : (
                    <Card title="Incidents" icon={TriangleAlert} actions={<Badge tone="up">All clear</Badge>}>
                        <div className="ov-incident">
                            <h3>{hasMonitors ? "Nothing needs you." : "Nothing to watch yet."}</h3>
                            <p>
                                {hasMonitors
                                    ? "Every monitor answered its last check. You'll hear about the ones that don't."
                                    : "Add a URL and Watchly checks it every 30 seconds."}
                            </p>
                            {!hasMonitors && (
                                <button className="btn btn--primary" onClick={() => navigate("/dashboard/websites")}>Add monitor</button>
                            )}
                        </div>
                    </Card>
                )}
            </div>

        </DashboardLayout>
    );
}

// The address without its scheme or trailing slash: the host, plus the path when there is one.
function toHost(url) {
    try {
        const { host, pathname, search } = new URL(url);
        return `${host}${pathname === "/" ? "" : pathname}${search}`;
    } catch {
        return url;
    }
}

// Uptime, response times and the full monitor list each have their own page; Overview only
// names the monitors that need you, and links to where the rest lives.
function NeedsAttention({ sites, hasMonitors, navigate }) {
    return (
        <Card title="Needs attention" icon={Activity} meta={sites.length || undefined}
              actions={hasMonitors && (
                  <button className="btn btn--ghost btn--sm" onClick={() => navigate("/dashboard/uptime")}>
                      <ChartLine size={14} />See uptime
                  </button>
              )}>
            {sites.length === 0 ? (
                <p className="ov-empty">{hasMonitors ? "Every monitor is up and fast." : "No monitors yet."}</p>
            ) : (
                <ul className="kit-list">
                    {sites.map((site) => (
                        <li key={site.id}>
                            <Badge tone={STATUS_TONE[site.status]}>{STATUS_LABEL[site.status]}</Badge>
                            <div className="kit-list__main">
                                <div className="kit-list__title" title={site.url}>{toHost(site.url)}</div>
                            </div>
                        </li>
                    ))}
                </ul>
            )}
        </Card>
    );
}

function monitorsHint(hasMonitors, down, slow) {
    if (!hasMonitors) return "Add your first monitor";
    if (down.length) return `${down.length} down: ${toHost(down[0].url)}`;
    if (slow.length) return `${slow.length} ${slow.length === 1 ? "is" : "are"} slow: ${toHost(slow[0].url)}`;
    return "All responding";
}

function incidentHint(alerts, agentIncidents) {
    if (alerts.length) return `Latest at ${toLocalTime(alerts[0].timestamp)}`;
    if (agentIncidents.length) return `Agent failing since ${toLocalTime(agentIncidents[0].opened_at)}`;
    return "None open";
}

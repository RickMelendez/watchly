import React, { useState, useEffect, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from "recharts";

import { Activity, Bot, ChartLine, Globe, Timer, TriangleAlert } from "lucide-react";

import DashboardLayout from "./DashboardLayout";
import { Badge, Card, EmptyState, Kpi, KpiRow, Loading } from "./dashboard/kit";
import { getDashboardSummary } from "../services/api";
import "./overview.css";

const REFRESH_MS = 30000;
const INK = "#0E1430";
const MAX_INCIDENT_ROWS = 3;
const MAX_TABLE_ROWS = 6;
const HISTORY_LABEL = { up: "Up", slow: "Slow", down: "Down" };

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

function formatMs(value) {
    return value >= 1000 ? `${(value / 1000).toFixed(1)} s` : `${Math.round(value)} ms`;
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
        avg_response_time: avgResponse = 0,
        active_alerts: openAlerts = 0,
        uptime_percentage: uptime = 0,
        response_trend: trend = [],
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
                <Kpi icon={Activity} label="Uptime" value={hasMonitors ? `${uptime}%` : "—"}
                     note={hasMonitors ? `Latest check across ${total} monitor${total === 1 ? "" : "s"}` : "No checks yet"} />
                <Kpi icon={Timer} label="Average response" value={hasMonitors ? formatMs(avgResponse) : "—"}
                     note={hasMonitors ? "Latest check, all monitors" : "No checks yet"} />
                <Kpi icon={TriangleAlert} label="Open incidents" value={openIncidents}
                     note={incidentHint(alerts, agentIncidents)} tone={openIncidents ? "down" : undefined} />
            </KpiRow>

            <div className="kit-grid-2">
                <Card title="Response time, last 24 hours" icon={ChartLine}
                      actions={<span className="kit-muted ov-chart__note">Average of all monitors</span>}>
                    <div className="ov-chart__body">
                        {trend.length === 0 ? (
                            <p className="ov-empty">The chart fills in after the first checks run.</p>
                        ) : (
                            <ResponsiveContainer width="100%" height="100%">
                                <LineChart data={trend} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                                    <CartesianGrid stroke="var(--border-subtle)" vertical={false} />
                                    <XAxis dataKey="time" stroke="var(--text-muted)" fontSize={12} tickLine={false} axisLine={false} />
                                    <YAxis stroke="var(--text-muted)" fontSize={12} tickLine={false} axisLine={false} tickFormatter={(v) => `${v}`} />
                                    <Tooltip
                                        contentStyle={{ background: "#fff", border: "1px solid var(--border)", borderRadius: 8, fontSize: 13 }}
                                        formatter={(v) => [formatMs(v), "Average"]}
                                    />
                                    <Line type="monotone" dataKey="response_time" stroke={INK} strokeWidth={1.75} dot={false} activeDot={{ r: 4, fill: "#FFC629", stroke: INK }} />
                                </LineChart>
                            </ResponsiveContainer>
                        )}
                    </div>
                </Card>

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

            <Card title="Monitors" icon={Globe} meta={sites.length}
                  actions={sites.length > MAX_TABLE_ROWS && (
                      <button className="btn btn--ghost btn--sm" onClick={() => navigate("/dashboard/websites")}>
                          View all {sites.length}
                      </button>
                  )}>
                <div className="kit-table-wrap">
                    <table>
                        <thead>
                            <tr>
                                <th>Status</th><th>Monitor</th><th>Uptime, 24 h</th><th>Response</th>
                                <th>Last 24 hours</th><th>Last check</th>
                            </tr>
                        </thead>
                        <tbody>
                            {sites.length === 0 ? (
                                <tr><td colSpan={6} className="ov-empty">No monitors yet.</td></tr>
                            ) : sites.slice(0, MAX_TABLE_ROWS).map((site) => (
                                <tr key={site.id}>
                                    <td><Badge tone={STATUS_TONE[site.status]}>{STATUS_LABEL[site.status] || site.status}</Badge></td>
                                    <td title={site.url}>
                                        <span className="kit-strong">{toHost(site.url)}</span>
                                        <span className="kit-sub">{site.url}</span>
                                    </td>
                                    <td className="kit-num">{site.last_check ? `${site.uptime_pct}%` : "—"}</td>
                                    <td className="kit-num">{site.response_time ? formatMs(site.response_time) : "—"}</td>
                                    <td><History states={site.history || []} /></td>
                                    <td className="kit-num kit-muted">{site.last_check ? timeAgo(site.last_check) : "Never"}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </Card>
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

function timeAgo(iso) {
    const seconds = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
    if (seconds < 60) return `${seconds} s ago`;
    if (seconds < 3600) return `${Math.round(seconds / 60)} min ago`;
    if (seconds < 86400) return `${Math.round(seconds / 3600)} h ago`;
    return `${Math.round(seconds / 86400)} d ago`;
}

// One bar per half hour, oldest first; gray where nothing ran.
function History({ states }) {
    return (
        <div className="ov-history" role="img"
             aria-label={`Last 24 hours: ${states.filter((s) => s === "down").length} half hours with a failed check`}>
            {states.map((state, i) => (
                <i key={i} className={`ov-history__bar${state ? ` ov-history__bar--${state}` : ""}`}
                   title={state ? HISTORY_LABEL[state] : "No checks"} />
            ))}
        </div>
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

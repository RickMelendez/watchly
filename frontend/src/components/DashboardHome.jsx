import React, { useState, useEffect, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from "recharts";

import DashboardLayout from "./DashboardLayout";
import { getDashboardSummary } from "../services/api";
import "./overview.css";

const REFRESH_MS = 30000;
const INK = "#0E1430";
const MAX_INCIDENT_ROWS = 3;

const STATUS_LABEL = { up: "Up", down: "Down", slow: "Slow" };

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
    const [refreshing, setRefreshing] = useState(false);

    const load = useCallback(async () => {
        setRefreshing(true);
        try {
            const res = await getDashboardSummary();
            setSummary(res.data);
            setLoadError(false);
        } catch {
            setLoadError(true);
        } finally {
            setRefreshing(false);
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
        onRefresh: load,
        refreshing,
        alertCount: summary?.active_alerts || 0,
    };

    if (!summary) {
        return (
            <DashboardLayout {...layoutProps}>
                {loadError ? (
                    <div className="ov-card ov-message">
                        <p>Could not reach the Watchly API. It can take a minute to wake up.</p>
                        <button className="btn-ghost" onClick={load}>Try again</button>
                    </div>
                ) : (
                    <div className="ov-card ov-message"><p>Loading your monitors…</p></div>
                )}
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
    const upCount = total - down.length;
    const hasMonitors = total > 0;

    return (
        <DashboardLayout {...layoutProps}>
            {loadError && (
                <div className="ov-banner">Showing the last data loaded. The API did not answer the latest refresh.</div>
            )}

            <section className="ov-kpis">
                <Kpi label="Monitors up" value={hasMonitors ? `${upCount} of ${total}` : "0"}
                     hint={!hasMonitors ? "Add your first monitor" : down.length ? `${down.length} down: ${down[0].name}` : "All responding"}
                     tone={down.length ? "down" : null} />
                <Kpi label="Uptime" value={hasMonitors ? `${uptime}%` : "—"}
                     hint={hasMonitors ? `Latest check across ${total} monitor${total === 1 ? "" : "s"}` : "No checks yet"} />
                <Kpi label="Average response" value={hasMonitors ? formatMs(avgResponse) : "—"}
                     hint={hasMonitors ? "Latest check, all monitors" : "No checks yet"} />
                <Kpi label="Open incidents" value={openIncidents}
                     hint={incidentHint(alerts, agentIncidents)}
                     tone={openIncidents ? "down" : null} />
            </section>

            <section className="ov-row">
                <div className="ov-card ov-chart">
                    <div className="ov-card__head">
                        <h2>Response time, last 24 hours</h2>
                        <span>Average of all monitors</span>
                    </div>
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
                </div>

                {alerts.length ? (
                    <div className="ov-card ov-incident">
                        <span className="ov-pill ov-pill--down">Down</span>
                        <h2>{alerts[0].website_name}</h2>
                        <p>{alerts[0].alert_type} since {toLocalTime(alerts[0].timestamp)}</p>
                        <ul>
                            {alerts.slice(0, MAX_INCIDENT_ROWS).map((a) => (
                                <li key={a.id}>
                                    <span>{toLocalTime(a.timestamp)}</span>
                                    {a.website_name}: {a.alert_type}
                                </li>
                            ))}
                        </ul>
                        {agentIncidents.length > 0 && (
                            <p>Also {agentIncidents.length} agent{agentIncidents.length === 1 ? "" : "s"} failing.</p>
                        )}
                        <button className="ov-incident__btn" onClick={() => navigate("/dashboard/incidents")}>Open incident</button>
                    </div>
                ) : agentIncidents.length ? (
                    <div className="ov-card ov-incident">
                        <span className="ov-pill ov-pill--down">Failing</span>
                        <h2>{agentIncidents[0].agent}</h2>
                        <p>{agentIncidents[0].project_name}: {agentIncidents[0].error_type || "run failed"} since {toLocalTime(agentIncidents[0].opened_at)}</p>
                        <ul>
                            {agentIncidents.slice(0, MAX_INCIDENT_ROWS).map((i) => (
                                <li key={i.id}>
                                    <span>{toLocalTime(i.last_failure_at)}</span>
                                    {i.agent}: {i.failures} failed run{i.failures === 1 ? "" : "s"}
                                </li>
                            ))}
                        </ul>
                        <button className="ov-incident__btn" onClick={() => navigate("/dashboard/agent-runs")}>Open agent runs</button>
                    </div>
                ) : (
                    <div className="ov-card ov-calm">
                        <span className="ov-pill ov-pill--up">All clear</span>
                        <h2>{hasMonitors ? "Nothing needs you." : "Nothing to watch yet."}</h2>
                        <p>
                            {hasMonitors
                                ? "Every monitor answered its last check. You'll hear about the ones that don't."
                                : "Add a URL and Watchly checks it every 30 seconds."}
                        </p>
                        {!hasMonitors && (
                            <button className="btn-accent" onClick={() => navigate("/dashboard/websites")}>Add monitor</button>
                        )}
                    </div>
                )}
            </section>

            <section className="ov-card ov-table">
                <table>
                    <thead>
                        <tr><th>Status</th><th>Monitor</th><th>Uptime</th><th>Response</th></tr>
                    </thead>
                    <tbody>
                        {sites.length === 0 ? (
                            <tr><td colSpan={4} className="ov-empty">No monitors yet.</td></tr>
                        ) : sites.map((site) => (
                            <tr key={site.id}>
                                <td><span className={`ov-pill ov-pill--${site.status}`}>{STATUS_LABEL[site.status] || site.status}</span></td>
                                <td>
                                    <div className="ov-site">{site.name}</div>
                                    <div className="ov-url">{site.url.replace(/^https?:\/\//, "")}</div>
                                </td>
                                <td className="ov-num">{site.uptime_pct}%</td>
                                <td className="ov-num">{site.response_time ? formatMs(site.response_time) : "—"}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </section>
        </DashboardLayout>
    );
}

function incidentHint(alerts, agentIncidents) {
    if (alerts.length) return `Latest at ${toLocalTime(alerts[0].timestamp)}`;
    if (agentIncidents.length) return `Agent failing since ${toLocalTime(agentIncidents[0].opened_at)}`;
    return "None open";
}

function Kpi({ label, value, hint, tone }) {
    return (
        <div className="ov-card ov-kpi">
            <div className="ov-kpi__label">{label}</div>
            <div className={`ov-kpi__value${tone ? ` ov-kpi__value--${tone}` : ""}`}>{value}</div>
            <div className="ov-kpi__hint">{hint}</div>
        </div>
    );
}

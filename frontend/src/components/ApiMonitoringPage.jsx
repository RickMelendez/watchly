import React, { useState, useEffect, useCallback } from "react";
import { Activity, ChartColumn, Clock, Globe, RadioTower, TriangleAlert, Zap } from "lucide-react";

import DashboardLayout from "./DashboardLayout";
import { Badge, Card, EmptyState, Kpi, KpiRow, Loading } from "./dashboard/kit";
import { getApiMonitoringSummary, getTelemetryRoutes, getTelemetryTraces } from "../services/api";

const REFRESH_MS = 30000;
const TRACE_LIMIT = 50;
const STATUS_TONE = { healthy: "up", degraded: "warn", down: "down" };
const METHOD_TONE = { GET: "up", POST: "info", PATCH: "warn", PUT: "warn", DELETE: "down" };
const BUCKET_COLORS = ["var(--color-online)", "#2f6fdb", "var(--color-slow)", "var(--color-down)"];

const fmtMs = (v) => (v > 0 ? `${v} ms` : "—");

// The backend stores naive UTC timestamps; without the Z the browser would read them as local time.
function timeAgo(ts) {
    if (!ts) return "—";
    const normalized = typeof ts === "string" && !ts.endsWith("Z") && !ts.includes("+") ? ts + "Z" : ts;
    const diff = Math.floor((Date.now() - new Date(normalized)) / 1000);
    if (diff < 60) return "just now";
    if (diff < 3600) return `${Math.floor(diff / 60)} min ago`;
    if (diff < 86400) return `${Math.floor(diff / 3600)} h ago`;
    return `${Math.floor(diff / 86400)} d ago`;
}

function httpTone(status) {
    if (!status) return "neutral";
    if (status >= 400) return "down";
    return status >= 300 ? "warn" : "up";
}

function MethodBadge({ method }) {
    return <Badge tone={METHOD_TONE[(method || "").toUpperCase()] || "neutral"}>{method}</Badge>;
}

export default function ApiMonitoringPage() {
    const [data, setData] = useState(null);
    const [loading, setLoading] = useState(true);
    const [routeStats, setRouteStats] = useState([]);
    const [traces, setTraces] = useState([]);

    const load = useCallback(async () => {
        setLoading(true);
        const [monRes, routesRes, tracesRes] = await Promise.allSettled([
            getApiMonitoringSummary(),
            getTelemetryRoutes(),
            getTelemetryTraces(TRACE_LIMIT),
        ]);
        if (monRes.status === "fulfilled") setData(monRes.value.data);
        if (routesRes.status === "fulfilled") setRouteStats(routesRes.value.data || []);
        if (tracesRes.status === "fulfilled") setTraces(tracesRes.value.data || []);
        setLoading(false);
    }, []);

    useEffect(() => {
        load();
        const id = setInterval(load, REFRESH_MS);
        return () => clearInterval(id);
    }, [load]);

    const {
        total_endpoints = 0,
        avg_latency = 0,
        error_rate = 0,
        uptime_30d = 0,
        latency_distribution = [],
        endpoints = [],
    } = data || {};
    const maxCount = Math.max(1, ...latency_distribution.map((b) => b.count));
    const isFirstLoad = loading && !data;

    return (
        <DashboardLayout pageTitle="API monitoring" subtitle="Endpoint latency percentiles, error rates and live traces"
                         onRefresh={load} refreshing={loading}>
            <KpiRow>
                <Kpi icon={Globe} label="Endpoints" value={isFirstLoad ? "—" : total_endpoints} />
                <Kpi icon={Zap} label="Average latency" value={isFirstLoad ? "—" : `${avg_latency} ms`} />
                <Kpi icon={TriangleAlert} label="Error rate" value={isFirstLoad ? "—" : `${error_rate}%`}
                     tone={error_rate > 1 ? "down" : undefined} />
                <Kpi icon={Clock} label="Uptime" value={isFirstLoad ? "—" : `${uptime_30d}%`} note="Last 30 days"
                     tone={uptime_30d && uptime_30d < 95 ? "down" : undefined} />
            </KpiRow>

            {isFirstLoad ? <Card><Loading text="Loading monitoring data…" /></Card> : total_endpoints === 0 ? (
                <Card title="Monitored endpoints" icon={RadioTower}>
                    <EmptyState icon={RadioTower} title="No endpoints yet" text="Add a monitor to see its latency and error rate here." />
                </Card>
            ) : (
                <>
                    <Card title="Latency distribution" icon={ChartColumn}>
                        <div className="api-dist">
                            {latency_distribution.map((item, i) => (
                                <div key={item.label} className="api-dist__row">
                                    <span className="kit-mono kit-muted">{item.label}</span>
                                    <div className="kit-bar">
                                        <span style={{ width: `${(item.count / maxCount) * 100}%`, background: BUCKET_COLORS[i] || "var(--ink)" }} />
                                    </div>
                                    <span className="kit-num">{item.count} <span className="kit-muted">checks ({item.pct}%)</span></span>
                                </div>
                            ))}
                        </div>
                    </Card>

                    <Card title="Monitored endpoints" icon={RadioTower} meta={endpoints.length}>
                        <div className="kit-table-wrap">
                            <table>
                                <thead>
                                    <tr>
                                        <th>Status</th>
                                        <th>Endpoint</th>
                                        <th className="kit-right">Checks / h</th>
                                        <th className="kit-right">p50</th>
                                        <th className="kit-right">p95</th>
                                        <th className="kit-right">p99</th>
                                        <th className="kit-right">Errors</th>
                                        <th className="kit-right">Uptime</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {endpoints.map((ep) => (
                                        <tr key={ep.id}>
                                            <td><Badge tone={STATUS_TONE[ep.status] || "neutral"}>{ep.status}</Badge></td>
                                            <td>
                                                <span className="kit-strong">{ep.name}</span>
                                                <span className="kit-sub">{ep.url.replace(/^https?:\/\//, "")}</span>
                                            </td>
                                            <td className="kit-right kit-num kit-muted">{ep.checks_per_hour}</td>
                                            <td className="kit-right kit-num">{fmtMs(ep.p50)}</td>
                                            <td className="kit-right kit-num">{fmtMs(ep.p95)}</td>
                                            <td className="kit-right kit-num">{fmtMs(ep.p99)}</td>
                                            <td className="kit-right kit-num">{ep.error_rate}%</td>
                                            <td className="kit-right kit-num">{ep.uptime_pct}%</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </Card>
                </>
            )}

            <Card title="Route performance, last 24 hours" icon={Activity} meta={routeStats.length}
                  actions={<span className="kit-muted ov-chart__note">From OpenTelemetry traces</span>}>
                {routeStats.length === 0 ? (
                    <EmptyState icon={Activity} title="No trace data yet" text="Routes show up here as requests reach the API." />
                ) : (
                    <div className="kit-table-wrap">
                        <table>
                            <thead>
                                <tr>
                                    <th>Method</th>
                                    <th>Route</th>
                                    <th className="kit-right">Calls</th>
                                    <th className="kit-right">Avg</th>
                                    <th className="kit-right">p50</th>
                                    <th className="kit-right">p95</th>
                                    <th className="kit-right">p99</th>
                                    <th className="kit-right">Errors</th>
                                </tr>
                            </thead>
                            <tbody>
                                {routeStats.map((r) => (
                                    <tr key={`${r.method} ${r.route}`}>
                                        <td><MethodBadge method={r.method} /></td>
                                        <td className="kit-mono">{r.route}</td>
                                        <td className="kit-right kit-num kit-muted">{r.count}</td>
                                        <td className="kit-right kit-num">{r.avg} ms</td>
                                        <td className="kit-right kit-num">{r.p50} ms</td>
                                        <td className="kit-right kit-num">{r.p95} ms</td>
                                        <td className="kit-right kit-num">{r.p99} ms</td>
                                        <td className="kit-right kit-num">{r.error_count > 0 ? `${r.error_count} (${r.error_rate}%)` : "0"}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </Card>

            {traces.length > 0 && (
                <Card title="Recent traces" icon={Activity} meta={traces.length}>
                    <div className="kit-table-wrap">
                        <table>
                            <thead>
                                <tr>
                                    <th>Trace ID</th>
                                    <th>Method</th>
                                    <th>Route</th>
                                    <th>Status</th>
                                    <th className="kit-right">Duration</th>
                                    <th className="kit-right">When</th>
                                </tr>
                            </thead>
                            <tbody>
                                {traces.map((t) => (
                                    <tr key={t.trace_id}>
                                        <td className="kit-mono kit-muted">{t.trace_id}</td>
                                        <td><MethodBadge method={t.method} /></td>
                                        <td className="kit-mono">{t.route}</td>
                                        <td><Badge tone={httpTone(t.http_status)}>{t.http_status || "—"}</Badge></td>
                                        <td className="kit-right kit-num">{t.duration_ms} ms</td>
                                        <td className="kit-right kit-muted">{timeAgo(t.timestamp)}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </Card>
            )}
        </DashboardLayout>
    );
}

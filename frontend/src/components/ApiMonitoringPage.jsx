import React, { useState, useEffect, useCallback } from "react";
import { Activity } from "lucide-react";

import DashboardLayout from "./DashboardLayout";
import { Badge, Card, EmptyState } from "./dashboard/kit";
import { getTelemetryRoutes, getTelemetryTraces } from "../services/api";

const REFRESH_MS = 30000;
const TRACE_LIMIT = 50;
const METHOD_TONE = { GET: "up", POST: "info", PATCH: "warn", PUT: "warn", DELETE: "down" };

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
    const [loading, setLoading] = useState(true);
    const [routeStats, setRouteStats] = useState([]);
    const [traces, setTraces] = useState([]);

    const load = useCallback(async () => {
        setLoading(true);
        const [routesRes, tracesRes] = await Promise.allSettled([
            getTelemetryRoutes(),
            getTelemetryTraces(TRACE_LIMIT),
        ]);
        if (routesRes.status === "fulfilled") setRouteStats(routesRes.value.data || []);
        if (tracesRes.status === "fulfilled") setTraces(tracesRes.value.data || []);
        setLoading(false);
    }, []);

    useEffect(() => {
        load();
        const id = setInterval(load, REFRESH_MS);
        return () => clearInterval(id);
    }, [load]);

    return (
        <DashboardLayout pageTitle="API monitoring" subtitle="Routes and traces of the Watchly API itself, from OpenTelemetry"
                         onRefresh={load} refreshing={loading}>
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

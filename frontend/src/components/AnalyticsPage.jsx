import React, { useState, useEffect, useCallback } from "react";
import { Activity, ChartColumn, ChartLine, Globe, Timer } from "lucide-react";
import {
    AreaChart, Area, XAxis, YAxis, CartesianGrid,
    Tooltip, ResponsiveContainer, BarChart, Bar, Cell,
} from "recharts";

import DashboardLayout from "./DashboardLayout";
import { Card, EmptyState, Kpi, KpiRow, Loading } from "./dashboard/kit";
import { getAnalyticsSummary, getApiMonitoringSummary } from "../services/api";

const INK = "#0E1430";
const TOP_SITES = 5;
const FAST_MS = 200;
const SLOW_MS = 500;
const TOOLTIP_STYLE = { background: "#fff", border: "1px solid var(--border)", borderRadius: 8, fontSize: 13 };
const AXIS_TICK = { fill: "var(--text-muted)", fontSize: 11 };
const BUCKET_COLORS = ["var(--color-online)", "#2f6fdb", "var(--color-slow)", "var(--color-down)"];

const fmtMs = (v) => (v > 0 ? `${v} ms` : "—");

function responseColor(ms) {
    if (ms < FAST_MS) return "var(--color-online)";
    return ms < SLOW_MS ? "var(--color-slow)" : "var(--color-down)";
}

export default function AnalyticsPage() {
    const [data, setData] = useState(null);
    const [latency, setLatency] = useState(null);
    const [loading, setLoading] = useState(true);

    const load = useCallback(async () => {
        setLoading(true);
        const [summaryRes, latencyRes] = await Promise.allSettled([getAnalyticsSummary(), getApiMonitoringSummary()]);
        setData(summaryRes.status === "fulfilled" ? summaryRes.value.data : null);
        setLatency(latencyRes.status === "fulfilled" ? latencyRes.value.data : null);
        setLoading(false);
    }, []);

    useEffect(() => { load(); }, [load]);

    const {
        total_checks = 0,
        avg_response_time = 0,
        response_trend = [],
        website_performance = [],
    } = data || {};
    const trendWithData = response_trend.filter((d) => d.response_time !== null);
    const { latency_distribution = [], endpoints = [] } = latency || {};
    const percentilesById = Object.fromEntries(endpoints.map((ep) => [ep.id, ep]));
    const maxBucket = Math.max(1, ...latency_distribution.map((b) => b.count));
    const topByResponseTime = website_performance.filter((w) => w.avg_response_time > 0).slice(0, TOP_SITES);

    return (
        <DashboardLayout pageTitle="Analytics" subtitle="Response times of your monitors over the last 30 days"
                         onRefresh={load} refreshing={loading}>
            {loading && !data ? <Card><Loading text="Loading analytics…" /></Card> : (
                <>
                    <KpiRow>
                        <Kpi icon={Activity} label="Checks" value={total_checks.toLocaleString()} note="All time" />
                        <Kpi icon={Timer} label="Average response" value={`${avg_response_time} ms`} note="Last 30 days" />
                    </KpiRow>

                    <div className="kit-grid-2">
                        <Card title="Response time trend" icon={ChartLine}
                              actions={<span className="kit-muted ov-chart__note">Daily average, all monitors</span>}>
                            <div className="an-chart">
                                {trendWithData.length === 0 ? <p className="an-chart__empty">No data yet</p> : (
                                    <ResponsiveContainer width="100%" height="100%">
                                        <AreaChart data={trendWithData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                                            <defs>
                                                <linearGradient id="rtGrad30" x1="0" y1="0" x2="0" y2="1">
                                                    <stop offset="5%" stopColor={INK} stopOpacity={0.12} />
                                                    <stop offset="95%" stopColor={INK} stopOpacity={0} />
                                                </linearGradient>
                                            </defs>
                                            <CartesianGrid vertical={false} stroke="var(--border-subtle)" />
                                            <XAxis dataKey="day" axisLine={false} tickLine={false} tick={AXIS_TICK} interval={4} />
                                            <YAxis axisLine={false} tickLine={false} tick={AXIS_TICK} tickFormatter={(v) => `${v} ms`} />
                                            <Tooltip contentStyle={TOOLTIP_STYLE} formatter={(v) => [`${v} ms`, "Average"]} />
                                            <Area type="monotone" dataKey="response_time" stroke={INK} strokeWidth={1.75}
                                                  fill="url(#rtGrad30)" connectNulls={false} />
                                        </AreaChart>
                                    </ResponsiveContainer>
                                )}
                            </div>
                        </Card>

                        <Card title="Slowest monitors" icon={ChartColumn}>
                            <div className="an-chart">
                                {topByResponseTime.length === 0 ? <p className="an-chart__empty">No data yet</p> : (
                                    <ResponsiveContainer width="100%" height="100%">
                                        <BarChart data={topByResponseTime} layout="vertical" margin={{ top: 0, right: 20, left: 10, bottom: 0 }} barSize={14}>
                                            <CartesianGrid horizontal={false} stroke="var(--border-subtle)" />
                                            <XAxis type="number" axisLine={false} tickLine={false} tick={AXIS_TICK} tickFormatter={(v) => `${v} ms`} />
                                            <YAxis type="category" dataKey="name" axisLine={false} tickLine={false} tick={AXIS_TICK} width={80} />
                                            <Tooltip cursor={{ fill: "var(--bg-elevated)" }} contentStyle={TOOLTIP_STYLE} formatter={(v) => [`${v} ms`, "Average"]} />
                                            <Bar dataKey="avg_response_time" radius={[0, 3, 3, 0]}>
                                                {topByResponseTime.map((entry) => <Cell key={entry.id} fill={responseColor(entry.avg_response_time)} />)}
                                            </Bar>
                                        </BarChart>
                                    </ResponsiveContainer>
                                )}
                            </div>
                        </Card>
                    </div>

                    {latency_distribution.length > 0 && (
                        <Card title="Latency distribution" icon={ChartColumn}>
                            <div className="latency-dist">
                                {latency_distribution.map((item, i) => (
                                    <div key={item.label} className="latency-dist__row">
                                        <span className="kit-mono kit-muted">{item.label}</span>
                                        <div className="kit-bar">
                                            <span style={{ width: `${(item.count / maxBucket) * 100}%`, background: BUCKET_COLORS[i] || "var(--ink)" }} />
                                        </div>
                                        <span className="kit-num">{item.count} <span className="kit-muted">checks ({item.pct}%)</span></span>
                                    </div>
                                ))}
                            </div>
                        </Card>
                    )}

                    <Card title="Monitor performance" icon={Globe} meta={website_performance.length}>
                        {website_performance.length === 0 ? (
                            <EmptyState icon={Globe} title="No monitors yet" text="Performance shows up after the first checks run." />
                        ) : (
                            <div className="kit-table-wrap">
                                <table>
                                    <thead>
                                        <tr>
                                            <th>Monitor</th>
                                            <th className="kit-right">Avg response</th>
                                            <th className="kit-right">p50</th>
                                            <th className="kit-right">p95</th>
                                            <th className="kit-right">p99</th>
                                            <th className="kit-right">Checks</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {website_performance.map((site) => {
                                            const percentiles = percentilesById[site.id] || {};
                                            return (
                                                <tr key={site.id}>
                                                    <td>
                                                        <span className="kit-strong">{site.name}</span>
                                                        <span className="kit-sub">{site.url.replace(/^https?:\/\//, "")}</span>
                                                    </td>
                                                    <td className="kit-right kit-num">{fmtMs(site.avg_response_time)}</td>
                                                    <td className="kit-right kit-num">{fmtMs(percentiles.p50)}</td>
                                                    <td className="kit-right kit-num">{fmtMs(percentiles.p95)}</td>
                                                    <td className="kit-right kit-num">{fmtMs(percentiles.p99)}</td>
                                                    <td className="kit-right kit-num kit-muted">{site.checks.toLocaleString()}</td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </Card>
                </>
            )}
        </DashboardLayout>
    );
}

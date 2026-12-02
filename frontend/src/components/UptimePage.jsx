import React, { useState, useEffect, useCallback } from "react";
import { Activity, CheckCircle2, AlertTriangle, XCircle } from "lucide-react";
import DashboardLayout from "./DashboardLayout";
import useWebsites from "../hooks/useWebsites";
import { fetchWebsiteMetrics, getUptimeHistory } from "../services/api";
import { OrbitalLoader } from "./ui/orbital-loader";

// Turn a real "last incident" timestamp into a human label
const formatLastIncident = (isoTimestamp, currentlyDown) => {
    if (currentlyDown) return "Ongoing";
    if (!isoTimestamp) return "None";
    const days = Math.floor((Date.now() - new Date(isoTimestamp).getTime()) / 86400000);
    if (days <= 0) return "Today";
    if (days === 1) return "1 day ago";
    return `${days} days ago`;
};

const UptimePage = () => {
    const { websites, loading: initialLoading } = useWebsites();
    const [enrichedSites, setEnrichedSites] = useState([]);
    const [loading, setLoading] = useState(true);

    const enrichData = useCallback(async () => {
        if (!websites.length) {
            setLoading(false);
            return;
        }

        const data = await Promise.all(
            websites.map(async (site) => {
                let metrics = { uptime: 0, response_time: 0 };
                try {
                    metrics = await fetchWebsiteMetrics(site.id);
                } catch { }

                // Real per-day history from the backend (no fabricated values)
                let history = [];
                let lastIncident = "None";
                try {
                    const res = await getUptimeHistory(site.id, 90);
                    history = res.data.history || [];
                    lastIncident = formatLastIncident(res.data.last_incident, res.data.currently_down);
                } catch { }

                return {
                    ...site,
                    uptimePercent: ((metrics.uptime || 0) * 100).toFixed(2),
                    avgResponse: (metrics.response_time || 0).toFixed(0),
                    history,
                    lastIncident,
                };
            })
        );
        setEnrichedSites(data);
        setLoading(false);
    }, [websites]);

    useEffect(() => {
        enrichData();
        const id = setInterval(enrichData, 30000);
        return () => clearInterval(id);
    }, [enrichData]);

    const overallUptime = enrichedSites.length
        ? (enrichedSites.reduce((sum, s) => sum + parseFloat(s.uptimePercent), 0) / enrichedSites.length).toFixed(2)
        : "0.00";

    if (initialLoading || loading) {
        return (
            <DashboardLayout pageTitle="Uptime Monitor">
                <div style={{ display: "flex", justifyContent: "center", padding: "3rem" }}>
                    <OrbitalLoader />
                </div>
            </DashboardLayout>
        );
    }

    return (
        <DashboardLayout pageTitle="Uptime Monitor">

            {/* Header section similar to Signal Dashboard */}
            <div style={{ marginBottom: "1.5rem" }}>
                <p style={{ color: "var(--text-secondary)", fontSize: "0.875rem", margin: "0 0 1.5rem 0" }}>
                    Track service availability and response times
                </p>

                {/* Overall Uptime Card */}
                <div style={{ display: "grid", gridTemplateColumns: "1fr", gap: "1rem" }}>
                    <div className="surface" style={{ padding: "1.25rem", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                        <div style={{ display: "flex", alignItems: "center", gap: "1rem" }}>
                            <div style={{ padding: "0.75rem", background: "rgba(34,197,94,0.1)", borderRadius: 8 }}>
                                <Activity size={20} color="#22c55e" />
                            </div>
                            <div>
                                <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.05em", fontWeight: 600 }}>
                                    Overall Uptime (90 Days)
                                </div>
                                <div style={{ fontSize: "1.75rem", fontWeight: 700, color: "#22c55e", fontFamily: "JetBrains Mono, monospace" }}>
                                    {overallUptime}%
                                </div>
                            </div>
                        </div>

                        {/* Legend */}
                        <div style={{ display: "flex", gap: "1rem", fontSize: "0.75rem", color: "var(--text-muted)" }}>
                            <div style={{ display: "flex", alignItems: "center", gap: "0.3rem" }}>
                                <div style={{ width: 8, height: 8, borderRadius: "50%", background: "#10B981" }} /> Operational
                            </div>
                            <div style={{ display: "flex", alignItems: "center", gap: "0.3rem" }}>
                                <div style={{ width: 8, height: 8, borderRadius: "50%", background: "#F59E0B" }} /> Degraded
                            </div>
                            <div style={{ display: "flex", alignItems: "center", gap: "0.3rem" }}>
                                <div style={{ width: 8, height: 8, borderRadius: "50%", background: "#EF4444" }} /> Down
                            </div>
                            <div style={{ display: "flex", alignItems: "center", gap: "0.3rem" }}>
                                <div style={{ width: 8, height: 8, borderRadius: "50%", background: "#2a2a2a" }} /> No data
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            {/* List of services with 90-day history bars */}
            <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
                {enrichedSites.length === 0 ? (
                    <div className="surface" style={{ padding: "3rem", textAlign: "center", color: "var(--text-muted)" }}>
                        No websites are currently being monitored.
                    </div>
                ) : (
                    enrichedSites.map((site) => (
                        <div key={site.id} className="surface" style={{ padding: "1.25rem" }}>
                            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: "1rem" }}>

                                {/* Name and URL */}
                                <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
                                    {site.uptimePercent >= 99 ? (
                                        <CheckCircle2 size={16} color="#10B981" />
                                    ) : site.uptimePercent >= 95 ? (
                                        <AlertTriangle size={16} color="#F59E0B" />
                                    ) : (
                                        <XCircle size={16} color="#EF4444" />
                                    )}
                                    <div>
                                        <div style={{ fontWeight: 600, color: "var(--text-primary)", fontSize: "0.9375rem" }}>
                                            {site.name}
                                        </div>
                                        <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", fontFamily: "JetBrains Mono, monospace" }}>
                                            {site.url.replace(/^https?:\/\//, '')}
                                        </div>
                                    </div>
                                </div>

                                {/* Stats Right Side */}
                                <div style={{ display: "flex", gap: "2rem", textAlign: "right" }}>
                                    <div>
                                        <div style={{ fontSize: "0.875rem", fontWeight: 600, color: site.uptimePercent >= 99 ? "#10B981" : (site.uptimePercent >= 95 ? "#F59E0B" : "#EF4444"), fontFamily: "JetBrains Mono, monospace" }}>
                                            {site.uptimePercent}%
                                        </div>
                                        <div style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>Uptime</div>
                                    </div>
                                    <div>
                                        <div style={{ fontSize: "0.875rem", fontWeight: 600, color: "var(--text-primary)", fontFamily: "JetBrains Mono, monospace" }}>
                                            {site.avgResponse}ms
                                        </div>
                                        <div style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>Avg Response</div>
                                    </div>
                                    <div>
                                        <div style={{ fontSize: "0.875rem", fontWeight: 600, color: "var(--text-primary)" }}>
                                            {site.lastIncident}
                                        </div>
                                        <div style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>Last Incident</div>
                                    </div>
                                </div>
                            </div>

                            {/* 90-Day Bar Chart (real data; gray = no checks recorded that day) */}
                            <div style={{ display: "flex", gap: "2px", height: "32px", width: "100%" }}>
                                {site.history.map((day, i) => {
                                    const color = day.status === "operational" ? "#10B981"
                                        : day.status === "degraded" ? "#F59E0B"
                                        : day.status === "down" ? "#EF4444"
                                        : "#2a2a2a"; // no_data
                                    const label = day.status === "no_data"
                                        ? `${day.date}: no data`
                                        : `${day.date}: ${day.status} (${day.uptime}% uptime)`;
                                    return (
                                        <div
                                            key={day.date || i}
                                            style={{
                                                flex: 1,
                                                borderRadius: 2,
                                                background: color,
                                                opacity: day.status === "no_data" ? 0.5 : 0.85,
                                            }}
                                            title={label}
                                        />
                                    );
                                })}
                            </div>

                            {/* X-axis labels */}
                            <div style={{ display: "flex", justifyContent: "space-between", marginTop: "0.5rem", fontSize: "0.6875rem", color: "var(--text-muted)" }}>
                                <span>90 days ago</span>
                                <div style={{ width: "100%", borderBottom: "1px dashed var(--border-subtle)", margin: "0.5rem 1rem", transform: "translateY(-4px)" }} />
                                <span>Today</span>
                            </div>
                        </div>
                    ))
                )}
            </div>
        </DashboardLayout>
    );
};

export default UptimePage;

import React, { useState, useEffect, useCallback } from "react";
import { Bell, CircleCheck, ExternalLink } from "lucide-react";

import DashboardLayout from "./DashboardLayout";
import { Badge, Card, EmptyState, Loading, Segmented } from "./dashboard/kit";
import api, { updateAlert } from "../services/api";

const REFRESH_MS = 30000;
const SEVERITY = {
    high: { tone: "down", label: "High" },
    medium: { tone: "warn", label: "Medium" },
    low: { tone: "info", label: "Low" },
};

// Alerts carry no severity field, so it is read from the alert type ("down", "slow", ...).
function getSeverity(alertType = "") {
    const type = alertType.toLowerCase();
    if (type.includes("down") || type.includes("offline")) return SEVERITY.high;
    if (type.includes("slow")) return SEVERITY.medium;
    return SEVERITY.low;
}

// The backend stores naive UTC timestamps; without the Z the browser would read them as local time.
function formatTime(ts) {
    if (!ts) return "—";
    const date = new Date(/[zZ]|[+-]\d\d:\d\d$/.test(ts) ? ts : ts + "Z");
    return isNaN(date) ? ts : date.toLocaleString();
}

export default function AlertsPage() {
    const [alerts, setAlerts] = useState([]);
    const [loading, setLoading] = useState(true);
    const [resolving, setResolving] = useState({});
    const [filter, setFilter] = useState("all");

    const fetchAlerts = useCallback(async () => {
        setLoading(true);
        try {
            const res = await api.get("/alerts");
            setAlerts(res.data || []);
        } catch {
            setAlerts([]);
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        fetchAlerts();
        const id = setInterval(fetchAlerts, REFRESH_MS);
        return () => clearInterval(id);
    }, [fetchAlerts]);

    const handleResolve = async (alertId) => {
        setResolving((p) => ({ ...p, [alertId]: true }));
        try {
            await updateAlert(alertId, "resolved");
            setAlerts((prev) => prev.map((a) => a.id === alertId ? { ...a, status: "resolved" } : a));
        } catch { }
        finally {
            setResolving((p) => ({ ...p, [alertId]: false }));
        }
    };

    const filtered = alerts.filter((a) => {
        if (filter === "unresolved") return a.status !== "resolved";
        if (filter === "resolved") return a.status === "resolved";
        return true;
    });
    const unresolvedCount = alerts.filter((a) => a.status !== "resolved").length;

    return (
        <DashboardLayout pageTitle="Alerts" subtitle="Every alert Watchly raised for your monitors"
                         alertCount={unresolvedCount} onRefresh={fetchAlerts} refreshing={loading}>
            <Card title="Alert history" icon={Bell} meta={filtered.length}
                  actions={
                      <Segmented label="Filter alerts" value={filter} onChange={setFilter} options={[
                          { value: "all", label: "All" },
                          { value: "unresolved", label: "Open", count: unresolvedCount },
                          { value: "resolved", label: "Resolved" },
                      ]} />
                  }>
                {loading && alerts.length === 0 ? (
                    <Loading text="Loading alerts…" />
                ) : filtered.length === 0 ? (
                    <EmptyState icon={CircleCheck}
                                title={filter === "unresolved" ? "No open alerts" : "No alerts yet"}
                                text={filter === "unresolved" ? "Every monitor is answering." : "Alerts show up here when a monitor fails a check."} />
                ) : (
                    <div className="kit-table-wrap">
                        <table>
                            <thead>
                                <tr>
                                    <th>Status</th>
                                    <th>Monitor</th>
                                    <th>Alert</th>
                                    <th>Severity</th>
                                    <th>Raised</th>
                                    <th className="kit-right"><span className="sr-only">Actions</span></th>
                                </tr>
                            </thead>
                            <tbody>
                                {filtered.map((alert) => {
                                    const severity = getSeverity(alert.alert_type);
                                    const isResolved = alert.status === "resolved";
                                    const site = alert.website_name || `Site #${alert.website_id}`;
                                    return (
                                        <tr key={alert.id}>
                                            <td><Badge tone={isResolved ? "up" : "down"}>{isResolved ? "Resolved" : "Open"}</Badge></td>
                                            <td>
                                                <span className="kit-inline">
                                                    <span className="kit-strong">{site}</span>
                                                    {/^https?:\/\//.test(site) && (
                                                        <a href={site} target="_blank" rel="noreferrer" className="kit-muted" aria-label={`Open ${site}`}>
                                                            <ExternalLink size={12} />
                                                        </a>
                                                    )}
                                                </span>
                                            </td>
                                            <td className="kit-muted">{alert.alert_type || "Check failed"}</td>
                                            <td><Badge tone={severity.tone}>{severity.label}</Badge></td>
                                            <td className="kit-num kit-muted">{formatTime(alert.timestamp)}</td>
                                            <td className="kit-right">
                                                {!isResolved && (
                                                    <button className="btn btn--secondary btn--sm" onClick={() => handleResolve(alert.id)}
                                                            disabled={resolving[alert.id]}>
                                                        {resolving[alert.id] ? "Resolving…" : "Resolve"}
                                                    </button>
                                                )}
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                )}
            </Card>
        </DashboardLayout>
    );
}

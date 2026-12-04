import React, { useState, useEffect, useCallback } from "react";
import { CircleCheck, Clock, TriangleAlert } from "lucide-react";

import DashboardLayout from "./DashboardLayout";
import { Badge, Card, EmptyState, Kpi, KpiRow, Loading, Segmented } from "./dashboard/kit";
import api, { updateAlert } from "../services/api";

const REFRESH_MS = 30000;

function getSeverity(alertType = "") {
    const type = alertType.toLowerCase();
    if (type.includes("down") || type.includes("offline") || type.includes("critical")) return { label: "Critical", tone: "down" };
    if (type.includes("slow") || type.includes("timeout") || type.includes("high")) return { label: "Warning", tone: "warn" };
    return { label: "Info", tone: "info" };
}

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

export default function IncidentsPage() {
    const [alerts, setAlerts] = useState([]);
    const [loading, setLoading] = useState(true);
    const [resolving, setResolving] = useState({});
    const [filter, setFilter] = useState("active");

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

    const activeCount = alerts.filter((a) => a.status !== "resolved").length;
    const resolvedCount = alerts.length - activeCount;
    const filtered = alerts.filter((a) => {
        if (filter === "active") return a.status !== "resolved";
        if (filter === "resolved") return a.status === "resolved";
        return true;
    });

    return (
        <DashboardLayout pageTitle="Incidents" subtitle="Active and past incidents across your monitors"
                         alertCount={activeCount} onRefresh={fetchAlerts} refreshing={loading}>
            <KpiRow>
                <Kpi icon={TriangleAlert} label="Active incidents" value={activeCount} tone={activeCount ? "down" : undefined}
                     note={activeCount ? "Waiting to be resolved" : "Nothing open"} />
                <Kpi icon={CircleCheck} label="Resolved" value={resolvedCount} />
                <Kpi icon={Clock} label="Total" value={alerts.length} note="All time" />
            </KpiRow>

            <Card title="Incident log" icon={TriangleAlert} meta={filtered.length}
                  actions={
                      <Segmented label="Filter incidents" value={filter} onChange={setFilter} options={[
                          { value: "active", label: "Active", count: activeCount },
                          { value: "resolved", label: "Resolved" },
                          { value: "all", label: "All" },
                      ]} />
                  }>
                {loading && alerts.length === 0 ? (
                    <Loading text="Loading incidents…" />
                ) : filtered.length === 0 ? (
                    <EmptyState icon={CircleCheck}
                                title={filter === "active" ? "No active incidents" : "No incidents found"}
                                text={filter === "active" ? "Every monitor is answering." : "There is no incident history yet."} />
                ) : (
                    <ul className="kit-list">
                        {filtered.map((alert) => {
                            const severity = getSeverity(alert.alert_type);
                            const isResolved = alert.status === "resolved";
                            return (
                                <li key={alert.id}>
                                    <Badge tone={isResolved ? "up" : severity.tone}>{isResolved ? "Resolved" : severity.label}</Badge>
                                    <div className="kit-list__main">
                                        <div className="kit-list__title">{alert.website_name || `Site #${alert.website_id}`}</div>
                                        <div className="kit-list__text">{alert.alert_type}</div>
                                    </div>
                                    <div className="kit-list__side">
                                        <span className="kit-inline"><Clock size={12} />{timeAgo(alert.timestamp)}</span>
                                        {!isResolved && (
                                            <button className="btn btn--secondary btn--sm" onClick={() => handleResolve(alert.id)}
                                                    disabled={resolving[alert.id]}>
                                                {resolving[alert.id] ? "Resolving…" : "Resolve"}
                                            </button>
                                        )}
                                    </div>
                                </li>
                            );
                        })}
                    </ul>
                )}
            </Card>
        </DashboardLayout>
    );
}

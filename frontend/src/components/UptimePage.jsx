import React, { useState, useEffect, useCallback } from "react";
import { Activity, Globe } from "lucide-react";

import DashboardLayout from "./DashboardLayout";
import { Badge, Card, EmptyState, Kpi, KpiRow, Loading } from "./dashboard/kit";
import useWebsites from "../hooks/useWebsites";
import { fetchWebsiteMetrics, getUptimeHistory } from "../services/api";
import "./uptime.css";

const REFRESH_MS = 30000;
const HISTORY_DAYS = 90;
const DAY_LABEL = { operational: "Operational", degraded: "Degraded", down: "Down", no_data: "No data" };

function formatLastIncident(isoTimestamp, isCurrentlyDown) {
    if (isCurrentlyDown) return "Ongoing";
    if (!isoTimestamp) return "None";
    const days = Math.floor((Date.now() - new Date(isoTimestamp).getTime()) / 86400000);
    if (days <= 0) return "Today";
    if (days === 1) return "1 day ago";
    return `${days} days ago`;
}

function uptimeTone(percent) {
    if (percent >= 99) return "up";
    return percent >= 95 ? "warn" : "down";
}

export default function UptimePage() {
    const { websites, loading: initialLoading } = useWebsites();
    const [enrichedSites, setEnrichedSites] = useState([]);
    const [loading, setLoading] = useState(true);

    const enrichData = useCallback(async () => {
        if (!websites.length) {
            setEnrichedSites([]);
            setLoading(false);
            return;
        }

        const data = await Promise.all(
            websites.map(async (site) => {
                let metrics = { uptime: 0, response_time: 0 };
                try {
                    metrics = await fetchWebsiteMetrics(site.id);
                } catch { }

                let history = [];
                let lastIncident = "None";
                try {
                    const res = await getUptimeHistory(site.id, HISTORY_DAYS);
                    history = res.data.history || [];
                    lastIncident = formatLastIncident(res.data.last_incident, res.data.currently_down);
                } catch { }

                return {
                    ...site,
                    uptimePercent: (metrics.uptime || 0) * 100,
                    avgResponse: Math.round(metrics.response_time || 0),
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
        const id = setInterval(enrichData, REFRESH_MS);
        return () => clearInterval(id);
    }, [enrichData]);

    const isLoading = initialLoading || loading;
    const overallUptime = enrichedSites.length
        ? enrichedSites.reduce((sum, s) => sum + s.uptimePercent, 0) / enrichedSites.length
        : null;
    const ongoing = enrichedSites.filter((s) => s.lastIncident === "Ongoing").length;

    return (
        <DashboardLayout pageTitle="Uptime" subtitle="Availability of every monitor over the last 90 days">
            <KpiRow>
                <Kpi icon={Activity} label="Overall uptime" tone={overallUptime !== null && overallUptime < 99 ? uptimeTone(overallUptime) : undefined}
                     value={overallUptime === null ? "—" : `${overallUptime.toFixed(2)}%`} note="Average across monitors" />
                <Kpi icon={Globe} label="Monitors" value={enrichedSites.length} note="With uptime history" />
                <Kpi icon={Activity} label="Down right now" value={ongoing} tone={ongoing ? "down" : undefined}
                     note={ongoing ? "Incident ongoing" : "All responding"} />
            </KpiRow>

            <Card title="90-day history" icon={Activity} meta={enrichedSites.length}
                  actions={<Legend />}>
                {isLoading ? (
                    <Loading text="Loading uptime history…" />
                ) : enrichedSites.length === 0 ? (
                    <EmptyState icon={Globe} title="No monitors yet" text="Add a monitor and its daily uptime shows up here." />
                ) : (
                    <ul className="kit-list">
                        {enrichedSites.map((site) => (
                            <li key={site.id} className="up-row">
                                <div className="up-row__head">
                                    <div className="kit-list__main">
                                        <div className="kit-list__title">{site.name}</div>
                                        <div className="kit-list__text">{site.url.replace(/^https?:\/\//, "")}</div>
                                    </div>
                                    <dl className="up-stats">
                                        <div><dt>Uptime</dt><dd><Badge tone={uptimeTone(site.uptimePercent)}>{site.uptimePercent.toFixed(2)}%</Badge></dd></div>
                                        <div><dt>Avg response</dt><dd className="kit-num">{site.avgResponse} ms</dd></div>
                                        <div><dt>Last incident</dt><dd>{site.lastIncident}</dd></div>
                                    </dl>
                                </div>
                                <div className="up-bars">
                                    {site.history.map((day, i) => (
                                        <i key={day.date || i} className={`up-bar up-bar--${day.status}`}
                                           title={day.status === "no_data" ? `${day.date}: no data` : `${day.date}: ${DAY_LABEL[day.status]} (${day.uptime}% uptime)`} />
                                    ))}
                                </div>
                                <div className="up-axis"><span>90 days ago</span><span>Today</span></div>
                            </li>
                        ))}
                    </ul>
                )}
            </Card>
        </DashboardLayout>
    );
}

function Legend() {
    return (
        <div className="up-legend">
            {["operational", "degraded", "down", "no_data"].map((status) => (
                <span key={status}><i className={`up-bar up-bar--${status}`} />{DAY_LABEL[status]}</span>
            ))}
        </div>
    );
}

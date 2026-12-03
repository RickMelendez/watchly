import React, { useState, useEffect, useRef, useCallback } from "react";
import { Globe, Activity, Clock, AlertTriangle, Zap, Plus } from "lucide-react";
import { useLocation } from "react-router-dom";

import DashboardLayout from "./DashboardLayout";
import StatsGrid from "./StatsGrid";
import WebsitesTable from "./WebsitesTable";
import useWebsites from "../hooks/useWebsites";
import api from "../services/api";
import { fetchWebsiteMetrics, addWebsite as apiAddWebsite, deleteWebsite } from "../services/api";

export default function WebsiteMonitorUI() {
  const { websites, loading: initialLoading, fetchWebsites } = useWebsites();
  // The header search sends ?q=; it narrows the table, not the totals above it.
  const query = (new URLSearchParams(useLocation().search).get("q") || "").trim().toLowerCase();
  const [metricsById, setMetricsById] = useState({});
  const [selectedFrequency, setSelectedFrequency] = useState(60);
  const [url, setUrl] = useState("");
  const [loading, setLoading] = useState(false);
  const [activeAlerts, setActiveAlerts] = useState(0);
  // notifications removed
  const [formError, setFormError] = useState("");
  const [refreshing, setRefreshing] = useState(false);

  const latestRequest = useRef(0);

  /* ── Alerts polling ──────────────────────────────── */
  const fetchActiveAlerts = useCallback(async () => {
    try {
      const res = await api.get("/alerts?status=unresolved");
      setActiveAlerts(res.data.length);
    } catch { }
  }, []);

  useEffect(() => {
    fetchActiveAlerts();
    const id = setInterval(fetchActiveAlerts, 10000);
    return () => clearInterval(id);
  }, [fetchActiveAlerts]);

  /* ── Status polling ──────────────────────────────── */
  const fetchStatuses = useCallback(async () => {
    if (websites.length === 0) {
      setMetricsById({});
      setRefreshing(false);
      return;
    }

    const request = ++latestRequest.current;
    setRefreshing(true);
    const results = await Promise.all(websites.map(async ({ id }) => {
      try {
        return [id, await fetchWebsiteMetrics(id)];
      } catch {
        return [id, null];
      }
    }));
    if (request !== latestRequest.current) return;

    setMetricsById(previous => Object.fromEntries(results.map(([id, metrics]) => {
      if (typeof metrics?.hasData !== "boolean") {
        return [id, previous[id] ?? { status: "Unavailable" }];
      }
      if (!metrics.hasData) return [id, { status: "Pending" }];

      const uptime = Number(metrics.uptime);
      const responseTime = Number(metrics.response_time);
      const status = uptime < 0.5 ? "Down" : responseTime > 500 ? "Slow" : "Online";
      return [id, {
        status,
        numericUptime: uptime,
        numericResponseTime: responseTime,
        uptime: `${(uptime * 100).toFixed(1)}%`,
        response_time: responseTime > 0 ? responseTime.toFixed(2) : "N/A",
      }];
    })));
    setRefreshing(false);
  }, [websites]);

  useEffect(() => {
    fetchStatuses();
    const interval = setInterval(fetchStatuses, 10000);
    return () => {
      clearInterval(interval);
      latestRequest.current += 1;
    };
  }, [fetchStatuses]);

  const monitoredWebsites = websites.map(site => ({
    ...site,
    ...metricsById[site.id],
    status: metricsById[site.id]?.status ?? "Loading…",
  }));
  const shownWebsites = query
    ? monitoredWebsites.filter(site => `${site.name} ${site.url}`.toLowerCase().includes(query))
    : monitoredWebsites;
  const uptimes = monitoredWebsites.map(site => site.numericUptime).filter(Number.isFinite);
  const responseTimes = monitoredWebsites.map(site => site.numericResponseTime).filter(time => time > 0);
  const average = values => values.reduce((sum, value) => sum + value, 0) / values.length;

  /* ── Add website ──────────────────────────────────── */
  const isValidUrl = (u) => { try { new URL(u); return true; } catch { return false; } };

  const handleAddWebsite = async (e) => {
    e.preventDefault();
    // new URL() quietly ignores a pasted leading or trailing tab, so trim before checking and sending.
    const cleanUrl = url.trim();
    if (!isValidUrl(cleanUrl)) { setFormError("Please enter a valid URL (e.g. https://example.com)"); return; }
    setLoading(true);
    setFormError("");
    try {
      await apiAddWebsite({ url: cleanUrl, name: cleanUrl, frequency: selectedFrequency });
      fetchWebsites();
      setUrl("");
    } catch (err) {
      setFormError(err.response?.data?.error || "Failed to add website. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  const removeWebsite = async (id) => {
    try { await deleteWebsite(id); fetchWebsites(); } catch { }
  };

  /* ── Stats config ────────────────────────────────── */
  const stats = [
    { icon: Globe, title: "Websites Monitored", value: websites.length, color: "text-blue-400" },
    { icon: Activity, title: "Uptime", value: uptimes.length ? `${(average(uptimes) * 100).toFixed(1)}%` : "—" },
    { icon: Clock, title: "Avg Response Time", value: responseTimes.length ? `${average(responseTimes).toFixed(2)} ms` : "—" },
    { icon: AlertTriangle, title: "Active Alerts", value: activeAlerts },
  ];

  /* ── Loading screen ──────────────────────────────── */
  if (initialLoading) {
    return (
      <div style={{ minHeight: "100vh", background: "var(--bg-base)", display: "flex", alignItems: "center", justifyContent: "center" }}>
        <div style={{ textAlign: "center" }}>
          <div style={{
            width: 36, height: 36, border: "2px solid var(--border)", borderTopColor: "#22c55e",
            borderRadius: "50%", animation: "spin 0.8s linear infinite", margin: "0 auto 1rem"
          }} />
          <p style={{ color: "var(--text-muted)", fontSize: "0.8125rem", fontFamily: "JetBrains Mono, monospace" }}>
            Fetching monitoring data...
          </p>
        </div>
      </div>
    );
  }

  return (
    <DashboardLayout
      pageTitle="Websites"
      alertCount={activeAlerts}
      refreshing={refreshing}
      onRefresh={fetchStatuses}
    >
      {/* ── Stats ──────────────────────────────────── */}
      <StatsGrid stats={stats} />

      {/* ── Add Website ────────────────────────────── */}
      <div
        className="surface"
        style={{ padding: "1.25rem", marginBottom: "1rem" }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginBottom: "0.875rem" }}>
          <Zap size={14} color="#22c55e" />
          <span style={{ fontSize: "0.8125rem", fontWeight: 600, color: "var(--text-primary)" }}>
            Add Website to Monitor
          </span>
        </div>

        <form onSubmit={handleAddWebsite} style={{ display: "flex", gap: "0.625rem", flexWrap: "wrap" }}>
          <input
            className="input-dark"
            style={{ flex: "1 1 300px" }}
            type="url"
            placeholder="https://example.com"
            value={url}
            onChange={(e) => { setUrl(e.target.value); setFormError(""); }}
            required
          />
          <select
            style={{ flex: "0 0 auto", minWidth: 130, background: "var(--bg-elevated)", border: "1px solid var(--border)", borderRadius: 6, padding: "0.5rem 0.75rem", color: "var(--text-primary)", fontSize: "0.8125rem", cursor: "pointer" }}
            value={selectedFrequency}
            onChange={(e) => setSelectedFrequency(Number(e.target.value))}
          >
            <option value={10}>10 seconds</option>
            <option value={30}>30 seconds</option>
            <option value={60}>1 minute</option>
            <option value={300}>5 minutes</option>
            <option value={600}>10 minutes</option>
            <option value={1800}>30 minutes</option>
            <option value={3600}>1 hour</option>
          </select>
          <button className="btn-accent" type="submit" disabled={loading} style={{ flexShrink: 0 }}>
            <Plus size={13} />
            {loading ? "Adding..." : "Add Website"}
          </button>
        </form>

        {formError && (
          <div style={{ marginTop: "0.625rem", fontSize: "0.8125rem", color: "#ef4444", display: "flex", alignItems: "center", gap: "0.375rem" }}>
            <AlertTriangle size={13} />
            {formError}
          </div>
        )}
      </div>

      {/* ── Websites Table ─────────────────────────── */}
      <div className="surface" style={{ overflow: "hidden" }}>
        <div
          style={{
            padding: "0.875rem 1rem",
            borderBottom: "1px solid var(--border)",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
          }}
        >
          <div>
            <span style={{ fontWeight: 600, fontSize: "0.875rem", color: "var(--text-primary)" }}>
              Monitored Websites
            </span>
            <span
              style={{
                marginLeft: "0.625rem",
                fontFamily: "JetBrains Mono, monospace",
                fontSize: "0.7rem",
                color: "var(--text-muted)",
                background: "var(--bg-elevated)",
                border: "1px solid var(--border)",
                padding: "0.1rem 0.4rem",
                borderRadius: 4,
              }}
            >
              {websites.length} total
            </span>
          </div>
          <div style={{ display: "flex", gap: "0.5rem" }}>
            <span style={{ fontSize: "0.6875rem", color: "#22c55e", display: "flex", alignItems: "center", gap: "0.3rem" }}>
              <span className="live-dot" /> Live
            </span>
          </div>
        </div>

        <WebsitesTable websites={shownWebsites} removeWebsite={removeWebsite} />
      </div>
    </DashboardLayout>
  );
}

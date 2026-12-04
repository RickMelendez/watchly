import React, { useState, useEffect, useRef, useCallback } from "react";
import { Activity, Globe, Plus, Timer, TrashIcon, TriangleAlert } from "lucide-react";
import { Link, useLocation } from "react-router-dom";

import DashboardLayout from "./DashboardLayout";
import WebsitesTable from "./WebsitesTable";
import { Card, Kpi, KpiRow } from "./dashboard/kit";
import useWebsites from "../hooks/useWebsites";
import api from "../services/api";
import { fetchWebsiteMetrics, addWebsite as apiAddWebsite, deleteWebsite, deleteAllWebsites } from "../services/api";
import "./overview.css";
import "./websites.css";

export default function WebsiteMonitorUI() {
  const { websites, loading: initialLoading, fetchWebsites } = useWebsites();
  // The header search sends ?q=; it narrows the table, not the totals above it.
  const query = (new URLSearchParams(useLocation().search).get("q") || "").trim().toLowerCase();
  const [metricsById, setMetricsById] = useState({});
  const [selectedFrequency, setSelectedFrequency] = useState(60);
  const [url, setUrl] = useState("");
  const [loading, setLoading] = useState(false);
  const [activeAlerts, setActiveAlerts] = useState(0);
  const [formError, setFormError] = useState("");
  const [isAtPlanLimit, setIsAtPlanLimit] = useState(false);
  const [isConfirmingDeleteAll, setIsConfirmingDeleteAll] = useState(false);
  const [isDeletingAll, setIsDeletingAll] = useState(false);
  const [deleteError, setDeleteError] = useState("");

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
      return;
    }

    const request = ++latestRequest.current;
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
      }];
    })));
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
      setIsAtPlanLimit(err.response?.data?.code === "plan_limit");
    } finally {
      setLoading(false);
    }
  };

  const removeWebsite = async (id) => {
    setDeleteError("");
    try {
      await deleteWebsite(id);
      fetchWebsites();
      return true;
    } catch {
      setDeleteError("We couldn’t delete that monitor. Try again in a moment.");
      return false;
    }
  };

  const handleDeleteAll = async () => {
    setIsDeletingAll(true);
    setDeleteError("");
    try {
      await deleteAllWebsites();
      setIsConfirmingDeleteAll(false);
      fetchWebsites();
      fetchActiveAlerts();
    } catch {
      setDeleteError("We couldn’t delete your monitors. Try again in a moment.");
    } finally {
      setIsDeletingAll(false);
    }
  };

  const downCount = monitoredWebsites.filter(site => site.status === "Down").length;
  const uptimePct = uptimes.length ? average(uptimes) * 100 : null;

  return (
    <DashboardLayout pageTitle="Websites" alertCount={activeAlerts}>
      <KpiRow>
        <Kpi icon={Globe} label="Monitors" value={websites.length}
             note={monitorsHint(websites.length, uptimes.length, downCount)} />
        <Kpi icon={Activity} label="Uptime" value={uptimePct === null ? "—" : `${uptimePct.toFixed(1)}%`}
             tone={uptimePct !== null && uptimePct < 99 ? "down" : undefined} note="Average of the last 10 checks" />
        <Kpi icon={Timer} label="Average response" value={responseTimes.length ? `${Math.round(average(responseTimes))} ms` : "—"}
             note="Across every monitor" />
        <Kpi icon={TriangleAlert} label="Open alerts" value={activeAlerts} tone={activeAlerts ? "down" : undefined}
             note={activeAlerts ? "Waiting to be resolved" : "None open"} />
      </KpiRow>

      <Card title="Add a monitor" icon={Plus}>
        <div>
          <form onSubmit={handleAddWebsite} className="ws-add__form">
            <input
              className="input"
              type="url"
              placeholder="https://example.com"
              aria-label="Address to monitor"
              value={url}
              onChange={(e) => { setUrl(e.target.value); setFormError(""); setIsAtPlanLimit(false); }}
              required
            />
            <select className="input ws-add__frequency" aria-label="Check every"
                    value={selectedFrequency} onChange={(e) => setSelectedFrequency(Number(e.target.value))}>
              {FREQUENCIES.map(([seconds, label]) => <option key={seconds} value={seconds}>Every {label}</option>)}
            </select>
            <button className="btn btn--primary" type="submit" disabled={loading}>
              <Plus size={15} />
              {loading ? "Adding…" : "Add monitor"}
            </button>
          </form>
          {formError && (
            <p className="ws-add__error" role="alert">
              {formError}
              {isAtPlanLimit && <> <Link to="/dashboard/billing">See your plan</Link></>}
            </p>
          )}
        </div>
      </Card>

      <Card title="Monitors" icon={Globe}
            meta={query ? `${shownWebsites.length} of ${websites.length}` : websites.length}
            actions={websites.length > 0 && !isConfirmingDeleteAll && (
              <button className="btn btn--danger btn--sm" type="button" onClick={() => setIsConfirmingDeleteAll(true)}>
                <TrashIcon size={14} />
                Delete all
              </button>
            )}>
        {isConfirmingDeleteAll && (
          <div className="ws-confirm" role="alertdialog" aria-label="Delete every monitor">
            <p>
              Delete {countMonitors(websites.length)}? Their check history and alerts go too, and alert
              emails stop. This can’t be undone.
            </p>
            <div className="ws-confirm__actions">
              <button className="btn btn--secondary" type="button" onClick={() => setIsConfirmingDeleteAll(false)} disabled={isDeletingAll}>
                Cancel
              </button>
              <button className="btn btn--danger-solid" type="button" onClick={handleDeleteAll} disabled={isDeletingAll}>
                {isDeletingAll ? "Deleting…" : `Delete ${countMonitors(websites.length)}`}
              </button>
            </div>
          </div>
        )}
        {deleteError && <p className="ws-add__error ws-delete-error" role="alert">{deleteError}</p>}
        <div className="kit-table-wrap">
          <WebsitesTable websites={shownWebsites} removeWebsite={removeWebsite} isFiltered={Boolean(query)} isLoading={initialLoading} />
        </div>
      </Card>
    </DashboardLayout>
  );
}

const FREQUENCIES = [
  [10, "10 seconds"], [30, "30 seconds"], [60, "minute"], [300, "5 minutes"],
  [600, "10 minutes"], [1800, "30 minutes"], [3600, "hour"],
];

function countMonitors(count) {
  return count === 1 ? "1 monitor" : `all ${count} monitors`;
}

function monitorsHint(total, checked, down) {
  if (!total) return "Add your first monitor";
  if (!checked) return "Checking…";
  return down ? `${down} down right now` : "All responding";
}

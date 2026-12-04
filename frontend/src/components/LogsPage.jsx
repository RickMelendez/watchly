import React, { useState, useEffect, useCallback } from "react";
import { ChevronDown, ChevronUp, Lightbulb, Plus, ScrollText, Search, Sparkles, Trash2, TrendingUp, TriangleAlert, X } from "lucide-react";

import DashboardLayout from "./DashboardLayout";
import { Badge, Card, EmptyState, Loading, Segmented } from "./dashboard/kit";
import { getLogs, addLog, clearLogs, analyzeLogsWithAI } from "../services/api";
import "./logs.css";

const LEVELS = ["ALL", "DEBUG", "INFO", "WARN", "ERROR"];
const LEVEL_TONE = { ERROR: "down", WARN: "warn", INFO: "up", DEBUG: "neutral" };
const EMPTY_FORM = { level: "INFO", service: "", message: "" };

function healthTone(score) {
    if (score >= 80) return "up";
    return score >= 50 ? "warn" : "down";
}

function BriefingList({ icon: Icon, title, items, emptyText }) {
    return (
        <div className="lg-brief__col">
            <div className="lg-brief__col-head"><Icon size={14} aria-hidden="true" />{title}</div>
            {items.length === 0 ? <p className="kit-muted">{emptyText}</p> : (
                <ul>{items.map((item) => <li key={item}>{item}</li>)}</ul>
            )}
        </div>
    );
}

function AIBriefingCard({ briefing, isLoading, onAnalyze, hasLogs }) {
    const [isExpanded, setIsExpanded] = useState(true);
    const analyzedCount = briefing?.log_breakdown
        ? Object.values(briefing.log_breakdown).reduce((a, b) => a + b, 0)
        : null;

    return (
        <Card title="AI log briefing" icon={Sparkles}
              meta={analyzedCount !== null ? `${analyzedCount} logs` : undefined}
              actions={
                  <>
                      {briefing && (
                          <Badge tone={healthTone(briefing.health_score)}>
                              {briefing.health_score}/100 · {briefing.health_label}
                          </Badge>
                      )}
                      <button className="btn btn--secondary btn--sm" onClick={onAnalyze} disabled={isLoading || !hasLogs}>
                          <Sparkles size={13} className={isLoading ? "kit-spin" : undefined} />
                          {isLoading ? "Analyzing…" : briefing ? "Analyze again" : "Analyze logs"}
                      </button>
                      {briefing && (
                          <button className="btn btn--ghost btn--icon btn--sm" onClick={() => setIsExpanded((v) => !v)}
                                  aria-label={isExpanded ? "Collapse briefing" : "Expand briefing"} aria-expanded={isExpanded}>
                              {isExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                          </button>
                      )}
                  </>
              }>
            {isLoading ? (
                <p className="kit-muted lg-brief__note">Reading logs and writing the briefing…</p>
            ) : !briefing ? (
                <p className="kit-muted lg-brief__note">
                    Get a health score, anomalies, predictions and recommendations from your latest logs.
                </p>
            ) : isExpanded && (
                <div className="lg-brief">
                    <p className="lg-brief__summary">{briefing.summary}</p>
                    {briefing.log_breakdown && (
                        <div className="lg-brief__levels">
                            {Object.entries(briefing.log_breakdown).map(([level, count]) => (
                                <Badge key={level} tone={LEVEL_TONE[level] || "neutral"}>{level}: {count}</Badge>
                            ))}
                        </div>
                    )}
                    <div className="lg-brief__cols">
                        <BriefingList icon={TriangleAlert} title="Anomalies" items={briefing.anomalies} emptyText="None detected" />
                        <BriefingList icon={TrendingUp} title="Predictions" items={briefing.predictions} emptyText="No risks predicted" />
                        <BriefingList icon={Lightbulb} title="Recommendations" items={briefing.recommendations} emptyText="Nothing to change" />
                    </div>
                </div>
            )}
        </Card>
    );
}

export default function LogsPage() {
    const [logs, setLogs] = useState([]);
    const [loading, setLoading] = useState(true);
    const [activeTab, setActiveTab] = useState("ALL");
    const [search, setSearch] = useState("");
    const [showForm, setShowForm] = useState(false);
    const [form, setForm] = useState(EMPTY_FORM);
    const [saving, setSaving] = useState(false);
    const [clearing, setClearing] = useState(false);
    const [briefing, setBriefing] = useState(null);
    const [analyzing, setAnalyzing] = useState(false);

    const load = useCallback(async () => {
        setLoading(true);
        try {
            const res = await getLogs(activeTab, search);
            setLogs(res.data || []);
        } catch {
            setLogs([]);
        } finally {
            setLoading(false);
        }
    }, [activeTab, search]);

    useEffect(() => { load(); }, [load]);

    const handleAnalyze = async () => {
        setAnalyzing(true);
        try {
            const res = await analyzeLogsWithAI();
            setBriefing(res.data);
        } catch {
            setBriefing(null);
        } finally {
            setAnalyzing(false);
        }
    };

    const handleAdd = async (e) => {
        e.preventDefault();
        if (!form.message) return;
        setSaving(true);
        try {
            const res = await addLog({ level: form.level, service: form.service || "app", message: form.message });
            setLogs((prev) => [res.data, ...prev]);
            setForm(EMPTY_FORM);
            setShowForm(false);
        } catch { }
        finally { setSaving(false); }
    };

    const handleClear = async () => {
        if (!window.confirm("Clear all logs? This cannot be undone.")) return;
        setClearing(true);
        try {
            await clearLogs();
            setLogs([]);
            setBriefing(null);
        } catch { }
        finally { setClearing(false); }
    };

    const setField = (field) => (e) => setForm((p) => ({ ...p, [field]: e.target.value }));

    return (
        <DashboardLayout pageTitle="Logs" subtitle="Search, filter and analyze logs across your services"
                         onRefresh={load} refreshing={loading}
                         actions={
                             <>
                                 <button className="btn btn--danger" onClick={handleClear} disabled={clearing || logs.length === 0}>
                                     <Trash2 size={14} />
                                     Clear logs
                                 </button>
                                 <button className={`btn ${showForm ? "btn--secondary" : "btn--primary"}`} onClick={() => setShowForm((v) => !v)}>
                                     {showForm ? <X size={14} /> : <Plus size={14} />}
                                     {showForm ? "Cancel" : "Add log"}
                                 </button>
                             </>
                         }>
            <AIBriefingCard briefing={briefing} isLoading={analyzing} onAnalyze={handleAnalyze} hasLogs={logs.length > 0} />

            {showForm && (
                <Card title="Add a log line" icon={Plus}>
                    <form onSubmit={handleAdd} className="kit-form">
                        <label>Level
                            <select className="input" value={form.level} onChange={setField("level")}>
                                {LEVELS.slice(1).map((level) => <option key={level} value={level}>{level}</option>)}
                            </select>
                        </label>
                        <label>Service<input className="input" value={form.service} onChange={setField("service")} placeholder="api-gateway" /></label>
                        <label>Message<input className="input" value={form.message} onChange={setField("message")} placeholder="Log message…" required /></label>
                        <button type="submit" className="btn btn--primary" disabled={saving}>{saving ? "Adding…" : "Add log"}</button>
                    </form>
                </Card>
            )}

            <Card title="Log explorer" icon={ScrollText} meta={logs.length}
                  actions={
                      <>
                          <label className="lg-search">
                              <Search size={14} aria-hidden="true" />
                              <input type="search" placeholder="Search logs" aria-label="Search logs"
                                     value={search} onChange={(e) => setSearch(e.target.value)} />
                          </label>
                          <Segmented label="Log level" value={activeTab} onChange={setActiveTab}
                                     options={LEVELS.map((level) => ({ value: level, label: level === "ALL" ? "All" : level }))} />
                      </>
                  }>
                {loading && logs.length === 0 ? (
                    <Loading text="Loading logs…" />
                ) : logs.length === 0 ? (
                    <EmptyState icon={ScrollText} title="No logs found" text="Add a log line, send logs with the API, or change the filters." />
                ) : (
                    <ol className="lg-lines">
                        {logs.map((log) => (
                            <li key={log.id} className={`lg-line lg-line--${(log.level || "").toLowerCase()}`}>
                                <time>{log.timestamp ? new Date(log.timestamp).toISOString().replace("T", " ").slice(0, 23) : "—"}</time>
                                <Badge tone={LEVEL_TONE[log.level] || "neutral"}>{log.level}</Badge>
                                <span className="lg-line__service">{log.service}</span>
                                <span className="lg-line__message">{log.message}</span>
                            </li>
                        ))}
                    </ol>
                )}
            </Card>
        </DashboardLayout>
    );
}

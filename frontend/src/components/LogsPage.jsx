import React, { useState, useEffect, useCallback } from "react";
import { ChevronDown, ChevronUp, FolderTree, Lightbulb, Plus, ScrollText, Search, Sparkles, Trash2, TrendingUp, TriangleAlert, X } from "lucide-react";

import DashboardLayout from "./DashboardLayout";
import { Badge, Card, EmptyState, Loading, Segmented } from "./dashboard/kit";
import TimeRangePicker, { ALL_TIME, toTimeBounds } from "./TimeRangePicker";
import { getLogs, getLogGroups, addLog, clearLogs, analyzeLogsWithAI } from "../services/api";
import "./logs.css";

const LEVELS = ["ALL", "DEBUG", "INFO", "WARN", "ERROR"];
const LEVEL_TONE = { ERROR: "down", WARN: "warn", INFO: "up", DEBUG: "neutral" };
const EMPTY_FORM = { level: "INFO", service: "", logGroup: "", message: "" };
const AGO_TICK_MS = 30000;

// Timestamps arrive as UTC with a Z, so Date shows them in the viewer's own time zone.
function formatStamp(iso) {
    return new Date(iso).toLocaleString(undefined, {
        month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit",
        fractionalSecondDigits: 3, hour12: false,
    });
}

function timeAgo(iso, now) {
    const seconds = Math.max(0, Math.floor((now - new Date(iso)) / 1000));
    if (seconds < 60) return `${seconds} s ago`;
    if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`;
    if (seconds < 86400) return `${Math.floor(seconds / 3600)} h ago`;
    return `${Math.floor(seconds / 86400)} d ago`;
}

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
    const [logGroup, setLogGroup] = useState("");
    const [groups, setGroups] = useState([]);
    const [range, setRange] = useState(ALL_TIME);
    const [now, setNow] = useState(Date.now());
    const [showForm, setShowForm] = useState(false);
    const [form, setForm] = useState(EMPTY_FORM);
    const [saving, setSaving] = useState(false);
    const [clearing, setClearing] = useState(false);
    const [briefing, setBriefing] = useState(null);
    const [analyzing, setAnalyzing] = useState(false);

    const loadGroups = useCallback(async () => {
        try {
            const res = await getLogGroups();
            setGroups(res.data || []);
        } catch {
            setGroups([]);
        }
    }, []);

    const load = useCallback(async () => {
        setLoading(true);
        try {
            const res = await getLogs({ level: activeTab, search, log_group: logGroup, ...toTimeBounds(range) });
            setLogs(res.data || []);
            setNow(Date.now());
        } catch {
            setLogs([]);
        } finally {
            setLoading(false);
        }
    }, [activeTab, search, logGroup, range]);

    useEffect(() => { load(); }, [load]);
    useEffect(() => { loadGroups(); }, [loadGroups]);

    useEffect(() => {
        const id = setInterval(() => setNow(Date.now()), AGO_TICK_MS);
        return () => clearInterval(id);
    }, []);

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
            await addLog({
                level: form.level,
                service: form.service.trim() || "app",
                log_group: form.logGroup.trim() || "default",
                message: form.message,
            });
            setForm(EMPTY_FORM);
            setShowForm(false);
            load();
            loadGroups();
        } catch { }
        finally { setSaving(false); }
    };

    const handleClear = async () => {
        if (!window.confirm("Clear all logs? This cannot be undone.")) return;
        setClearing(true);
        try {
            await clearLogs();
            setLogs([]);
            setGroups([]);
            setLogGroup("");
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
                        <label>Log group<input className="input" value={form.logGroup} onChange={setField("logGroup")} placeholder="/hbnb/api" maxLength={100} /></label>
                        <label>Service<input className="input" value={form.service} onChange={setField("service")} placeholder="api-gateway" maxLength={100} /></label>
                        <label>Message<input className="input" value={form.message} onChange={setField("message")} placeholder="Log message…" required /></label>
                        <button type="submit" className="btn btn--primary" disabled={saving}>{saving ? "Adding…" : "Add log"}</button>
                    </form>
                </Card>
            )}

            <div className="lg-filters">
                <label className="lg-group">
                    <FolderTree size={14} aria-hidden="true" />
                    <select aria-label="Log group" value={logGroup} onChange={(e) => setLogGroup(e.target.value)}>
                        <option value="">All log groups</option>
                        {groups.map((g) => (
                            <option key={g.log_group} value={g.log_group}>{g.log_group} ({g.count})</option>
                        ))}
                    </select>
                </label>
                <TimeRangePicker value={range} onChange={setRange} />
            </div>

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
                    <EmptyState icon={ScrollText} title="No logs found" text="Add a log line, send logs with the API, or widen the time range and filters." />
                ) : (
                    <ol className="lg-lines">
                        {logs.map((log) => (
                            <li key={log.id} className={`lg-line lg-line--${(log.level || "").toLowerCase()}`}>
                                <time dateTime={log.timestamp} title={log.timestamp}>{formatStamp(log.timestamp)}</time>
                                <span className="lg-line__ago">{timeAgo(log.timestamp, now)}</span>
                                <Badge tone={LEVEL_TONE[log.level] || "neutral"}>{log.level}</Badge>
                                <span className="lg-line__service" title={log.log_group}>{log.log_group}</span>
                                <span className="lg-line__service" title={log.service}>{log.service}</span>
                                <span className="lg-line__message">{log.message}</span>
                            </li>
                        ))}
                    </ol>
                )}
            </Card>
        </DashboardLayout>
    );
}

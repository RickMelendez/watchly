import React, { useState, useEffect, useCallback } from "react";
import {
    Search, RefreshCw, Plus, Trash2, X,
    Sparkles, AlertTriangle, TrendingUp, CheckCircle2,
    Lightbulb, Activity, ChevronDown, ChevronUp,
} from "lucide-react";
import DashboardLayout from "./DashboardLayout";
import { getLogs, addLog, clearLogs, analyzeLogsWithAI } from "../services/api";
import { OrbitalLoader } from "./ui/orbital-loader";

/* ─── Constants ──────────────────────────────────────── */
const LEVELS = ["ALL", "DEBUG", "INFO", "WARN", "ERROR"];

const levelStyle = (level) => {
    switch (level) {
        case "ERROR": return { bg: "rgba(239,68,68,0.15)",  color: "#EF4444" };
        case "WARN":  return { bg: "rgba(245,158,11,0.15)", color: "#F59E0B" };
        case "INFO":  return { bg: "rgba(16,185,129,0.15)", color: "#10B981" };
        case "DEBUG": return { bg: "var(--bg-elevated)",    color: "var(--text-muted)" };
        default:      return { bg: "var(--bg-elevated)",    color: "var(--text-secondary)" };
    }
};

const msgColor = (level) => {
    switch (level) {
        case "ERROR": return "#EF4444";
        case "WARN":  return "#FCD34D";
        case "DEBUG": return "var(--text-muted)";
        default:      return "var(--text-secondary)";
    }
};

const healthColor = (score) => {
    if (score >= 80) return { text: "#22c55e", bg: "rgba(34,197,94,0.1)", border: "rgba(34,197,94,0.25)" };
    if (score >= 50) return { text: "#F59E0B", bg: "rgba(245,158,11,0.1)", border: "rgba(245,158,11,0.25)" };
    return { text: "#EF4444", bg: "rgba(239,68,68,0.1)", border: "rgba(239,68,68,0.25)" };
};

/* ─── AI Briefing Panel ──────────────────────────────── */
function AIBriefingPanel({ briefing, loading, onAnalyze, hasLogs }) {
    const [expanded, setExpanded] = useState(true);

    const hc = briefing ? healthColor(briefing.health_score) : null;

    return (
        <div
            className="surface"
            style={{
                marginBottom: "1.25rem",
                border: "1px solid rgba(34,197,94,0.2)",
                background: "linear-gradient(135deg, rgba(34,197,94,0.04) 0%, var(--bg-surface) 60%)",
                overflow: "hidden",
            }}
        >
            {/* Header */}
            <div
                style={{
                    padding: "0.875rem 1.25rem",
                    borderBottom: briefing && expanded ? "1px solid var(--border)" : "none",
                    display: "flex",
                    alignItems: "center",
                    gap: "0.75rem",
                    cursor: briefing ? "pointer" : "default",
                }}
                onClick={() => briefing && setExpanded(v => !v)}
            >
                <div style={{
                    width: 28, height: 28, borderRadius: 8,
                    background: "rgba(34,197,94,0.15)",
                    border: "1px solid rgba(34,197,94,0.3)",
                    display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0,
                }}>
                    <Sparkles size={14} color="#4ade80" />
                </div>

                <div style={{ flex: 1 }}>
                    <span style={{ fontWeight: 600, fontSize: "0.875rem", color: "var(--text-primary)" }}>
                        AI Log Briefing
                    </span>
                    {briefing && (
                        <span style={{
                            marginLeft: "0.5rem",
                            fontSize: "0.7rem",
                            color: "var(--text-muted)",
                            fontFamily: "JetBrains Mono, monospace",
                        }}>
                            {briefing.log_breakdown
                                ? `${Object.values(briefing.log_breakdown).reduce((a, b) => a + b, 0)} logs analyzed`
                                : "analysis ready"}
                        </span>
                    )}
                </div>

                {/* Health score badge */}
                {briefing && (
                    <div style={{
                        padding: "0.2rem 0.6rem", borderRadius: 9999,
                        background: hc.bg, color: hc.text, border: `1px solid ${hc.border}`,
                        fontSize: "0.75rem", fontWeight: 700, fontFamily: "JetBrains Mono, monospace",
                    }}>
                        {briefing.health_score}/100 · {briefing.health_label}
                    </div>
                )}

                {/* Analyze button */}
                <button
                    onClick={e => { e.stopPropagation(); onAnalyze(); }}
                    disabled={loading || !hasLogs}
                    style={{
                        display: "flex", alignItems: "center", gap: "0.375rem",
                        padding: "0.4rem 0.875rem", borderRadius: 6,
                        border: "1px solid rgba(34,197,94,0.35)",
                        background: loading ? "rgba(34,197,94,0.05)" : "rgba(34,197,94,0.12)",
                        color: "#4ade80",
                        fontSize: "0.8rem", fontWeight: 600, cursor: loading ? "not-allowed" : "pointer",
                        fontFamily: "inherit", flexShrink: 0, opacity: !hasLogs ? 0.4 : 1,
                    }}
                >
                    <Sparkles size={12} style={{ animation: loading ? "spin 1.5s linear infinite" : "none" }} />
                    {loading ? "Analyzing..." : briefing ? "Re-analyze" : "Analyze Logs"}
                </button>

                {briefing && (
                    expanded
                        ? <ChevronUp size={14} color="var(--text-muted)" />
                        : <ChevronDown size={14} color="var(--text-muted)" />
                )}
            </div>

            {/* Body */}
            {!briefing && !loading && (
                <div style={{
                    padding: "1.25rem",
                    color: "var(--text-muted)", fontSize: "0.8375rem",
                    display: "flex", alignItems: "center", gap: "0.5rem",
                }}>
                    <Sparkles size={14} color="#4ade80" />
                    Click "Analyze Logs" to get an AI briefing — health score, anomalies, predictions, and recommendations.
                </div>
            )}

            {loading && (
                <div style={{ padding: "1.5rem", display: "flex", alignItems: "center", gap: "0.75rem" }}>
                    <div style={{
                        width: 18, height: 18, borderRadius: "50%",
                        border: "2px solid rgba(34,197,94,0.2)",
                        borderTopColor: "#4ade80",
                        animation: "spin 0.8s linear infinite", flexShrink: 0,
                    }} />
                    <span style={{ color: "var(--text-secondary)", fontSize: "0.875rem" }}>
                        Reading logs and generating briefing…
                    </span>
                </div>
            )}

            {briefing && expanded && (
                <div style={{ padding: "1.25rem", display: "flex", flexDirection: "column", gap: "1rem" }}>

                    {/* Summary */}
                    <p style={{ margin: 0, color: "var(--text-secondary)", fontSize: "0.875rem", lineHeight: 1.65 }}>
                        {briefing.summary}
                    </p>

                    {/* Log breakdown pills */}
                    {briefing.log_breakdown && (
                        <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
                            {Object.entries(briefing.log_breakdown).map(([lvl, count]) => {
                                const s = levelStyle(lvl);
                                return (
                                    <span key={lvl} style={{
                                        padding: "0.2rem 0.6rem", borderRadius: 9999,
                                        background: s.bg, color: s.color,
                                        fontSize: "0.75rem", fontWeight: 600,
                                        fontFamily: "JetBrains Mono, monospace",
                                    }}>
                                        {lvl}: {count}
                                    </span>
                                );
                            })}
                        </div>
                    )}

                    {/* Three columns: anomalies | predictions | recommendations */}
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "1rem" }}>

                        {/* Anomalies */}
                        <div style={{
                            background: "rgba(239,68,68,0.05)", border: "1px solid rgba(239,68,68,0.15)",
                            borderRadius: 8, padding: "0.875rem",
                        }}>
                            <div style={{ display: "flex", alignItems: "center", gap: "0.4rem", marginBottom: "0.625rem" }}>
                                <AlertTriangle size={13} color="#EF4444" />
                                <span style={{ fontSize: "0.7rem", fontWeight: 700, color: "#EF4444", textTransform: "uppercase", letterSpacing: "0.08em" }}>
                                    Anomalies
                                </span>
                            </div>
                            {briefing.anomalies.length === 0 ? (
                                <div style={{ display: "flex", alignItems: "center", gap: "0.375rem", color: "#22c55e", fontSize: "0.8125rem" }}>
                                    <CheckCircle2 size={12} />
                                    None detected
                                </div>
                            ) : (
                                <ul style={{ margin: 0, padding: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: "0.4rem" }}>
                                    {briefing.anomalies.map((a, i) => (
                                        <li key={i} style={{ fontSize: "0.8125rem", color: "var(--text-secondary)", lineHeight: 1.5, display: "flex", gap: "0.375rem" }}>
                                            <span style={{ color: "#EF4444", flexShrink: 0, marginTop: "0.15rem" }}>·</span>
                                            {a}
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </div>

                        {/* Predictions */}
                        <div style={{
                            background: "rgba(245,158,11,0.05)", border: "1px solid rgba(245,158,11,0.15)",
                            borderRadius: 8, padding: "0.875rem",
                        }}>
                            <div style={{ display: "flex", alignItems: "center", gap: "0.4rem", marginBottom: "0.625rem" }}>
                                <TrendingUp size={13} color="#F59E0B" />
                                <span style={{ fontSize: "0.7rem", fontWeight: 700, color: "#F59E0B", textTransform: "uppercase", letterSpacing: "0.08em" }}>
                                    Predictions
                                </span>
                            </div>
                            {briefing.predictions.length === 0 ? (
                                <div style={{ display: "flex", alignItems: "center", gap: "0.375rem", color: "#22c55e", fontSize: "0.8125rem" }}>
                                    <CheckCircle2 size={12} />
                                    No risks predicted
                                </div>
                            ) : (
                                <ul style={{ margin: 0, padding: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: "0.4rem" }}>
                                    {briefing.predictions.map((p, i) => (
                                        <li key={i} style={{ fontSize: "0.8125rem", color: "var(--text-secondary)", lineHeight: 1.5, display: "flex", gap: "0.375rem" }}>
                                            <span style={{ color: "#F59E0B", flexShrink: 0, marginTop: "0.15rem" }}>·</span>
                                            {p}
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </div>

                        {/* Recommendations */}
                        <div style={{
                            background: "rgba(34,197,94,0.05)", border: "1px solid rgba(34,197,94,0.15)",
                            borderRadius: 8, padding: "0.875rem",
                        }}>
                            <div style={{ display: "flex", alignItems: "center", gap: "0.4rem", marginBottom: "0.625rem" }}>
                                <Lightbulb size={13} color="#22c55e" />
                                <span style={{ fontSize: "0.7rem", fontWeight: 700, color: "#22c55e", textTransform: "uppercase", letterSpacing: "0.08em" }}>
                                    Recommendations
                                </span>
                            </div>
                            {briefing.recommendations.length === 0 ? (
                                <p style={{ margin: 0, fontSize: "0.8125rem", color: "var(--text-muted)" }}>—</p>
                            ) : (
                                <ul style={{ margin: 0, padding: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: "0.4rem" }}>
                                    {briefing.recommendations.map((r, i) => (
                                        <li key={i} style={{ fontSize: "0.8125rem", color: "var(--text-secondary)", lineHeight: 1.5, display: "flex", gap: "0.375rem" }}>
                                            <span style={{ color: "#22c55e", flexShrink: 0, marginTop: "0.15rem" }}>·</span>
                                            {r}
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}

/* ─── Main Page ──────────────────────────────────────── */
const EMPTY_FORM_STATE = { level: "INFO", service: "", message: "" };

export default function LogsPage() {
    const [logs, setLogs]           = useState([]);
    const [loading, setLoading]     = useState(true);
    const [activeTab, setActiveTab] = useState("ALL");
    const [search, setSearch]       = useState("");
    const [showForm, setShowForm]   = useState(false);
    const [form, setForm]           = useState(EMPTY_FORM_STATE);
    const [saving, setSaving]       = useState(false);
    const [clearing, setClearing]   = useState(false);

    const [briefing, setBriefing]         = useState(null);
    const [analyzing, setAnalyzing]       = useState(false);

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
            const res = await addLog({
                level: form.level,
                service: form.service || "app",
                message: form.message,
            });
            setLogs(prev => [res.data, ...prev]);
            setForm(EMPTY_FORM_STATE);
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

    return (
        <DashboardLayout pageTitle="Log Explorer" onRefresh={load}>
            <p style={{ color: "var(--text-secondary)", fontSize: "0.875rem", margin: "0 0 1.25rem 0" }}>
                Search, filter, and analyze logs across all services with AI
            </p>

            {/* AI Briefing Panel */}
            <AIBriefingPanel
                briefing={briefing}
                loading={analyzing}
                onAnalyze={handleAnalyze}
                hasLogs={logs.length > 0}
            />

            {/* Log Explorer Card */}
            <div className="surface" style={{ display: "flex", flexDirection: "column", height: "calc(100vh - 320px)", minHeight: 300 }}>

                {/* Toolbar */}
                <div style={{
                    padding: "1rem",
                    borderBottom: "1px solid var(--border)",
                    display: "flex", alignItems: "center", gap: "0.75rem", flexWrap: "wrap",
                }}>
                    {/* Search */}
                    <div style={{ flex: 1, minWidth: 200, position: "relative" }}>
                        <Search size={16} color="var(--text-muted)" style={{
                            position: "absolute", left: "0.875rem", top: "50%",
                            transform: "translateY(-50%)", pointerEvents: "none",
                        }} />
                        <input
                            type="text"
                            placeholder="Search logs…"
                            value={search}
                            onChange={e => setSearch(e.target.value)}
                            style={{
                                width: "100%", background: "var(--bg-elevated)",
                                border: "1px solid var(--border)", borderRadius: 8,
                                padding: "0.625rem 1rem 0.625rem 2.5rem",
                                color: "var(--text-primary)", fontSize: "0.875rem",
                                outline: "none", fontFamily: "inherit", boxSizing: "border-box",
                            }}
                        />
                    </div>

                    {/* Level tabs */}
                    <div style={{
                        display: "flex", background: "var(--bg-elevated)",
                        padding: "0.25rem", borderRadius: 8, border: "1px solid var(--border)",
                    }}>
                        {LEVELS.map(tab => (
                            <button
                                key={tab}
                                onClick={() => setActiveTab(tab)}
                                style={{
                                    padding: "0.4rem 0.75rem", borderRadius: 6,
                                    fontSize: "0.75rem", fontWeight: 600,
                                    color: activeTab === tab ? "var(--text-primary)" : "var(--text-muted)",
                                    background: activeTab === tab ? "var(--border)" : "transparent",
                                    border: "none", cursor: "pointer", fontFamily: "inherit",
                                }}
                            >
                                {tab}
                            </button>
                        ))}
                    </div>

                    {/* Actions */}
                    <button className="btn-ghost" onClick={load} disabled={loading} style={{ padding: "0.45rem 0.75rem" }}>
                        <RefreshCw size={13} style={{ animation: loading ? "spin 0.8s linear infinite" : "none" }} />
                        Refresh
                    </button>
                    <button
                        onClick={() => setShowForm(v => !v)}
                        style={{
                            display: "flex", alignItems: "center", gap: "0.375rem",
                            padding: "0.45rem 0.875rem", borderRadius: 6,
                            border: "1px solid rgba(34,197,94,0.3)",
                            background: "rgba(34,197,94,0.1)", color: "#22c55e",
                            fontSize: "0.8125rem", fontWeight: 500, cursor: "pointer", fontFamily: "inherit",
                        }}
                    >
                        {showForm ? <X size={13} /> : <Plus size={13} />}
                        {showForm ? "Cancel" : "Add Log"}
                    </button>
                    <button
                        className="btn-ghost"
                        onClick={handleClear}
                        disabled={clearing}
                        style={{ padding: "0.45rem 0.75rem", color: "#ef4444", borderColor: "rgba(239,68,68,0.2)" }}
                    >
                        <Trash2 size={13} />
                        Clear
                    </button>
                </div>

                {/* Add form */}
                {showForm && (
                    <div style={{
                        padding: "0.875rem 1rem",
                        borderBottom: "1px solid var(--border)",
                        background: "var(--bg-elevated)",
                    }}>
                        <form onSubmit={handleAdd} style={{ display: "flex", gap: "0.75rem", alignItems: "flex-end", flexWrap: "wrap" }}>
                            <div>
                                <label style={{ fontSize: "0.7rem", color: "var(--text-muted)", display: "block", marginBottom: "0.25rem" }}>Level</label>
                                <select
                                    className="input"
                                    style={{ width: 90 }}
                                    value={form.level}
                                    onChange={e => setForm(p => ({ ...p, level: e.target.value }))}
                                >
                                    {["DEBUG", "INFO", "WARN", "ERROR"].map(l => <option key={l} value={l}>{l}</option>)}
                                </select>
                            </div>
                            <div>
                                <label style={{ fontSize: "0.7rem", color: "var(--text-muted)", display: "block", marginBottom: "0.25rem" }}>Service</label>
                                <input
                                    className="input"
                                    style={{ width: 140 }}
                                    value={form.service}
                                    onChange={e => setForm(p => ({ ...p, service: e.target.value }))}
                                    placeholder="api-gateway"
                                />
                            </div>
                            <div style={{ flex: 1, minWidth: 240 }}>
                                <label style={{ fontSize: "0.7rem", color: "var(--text-muted)", display: "block", marginBottom: "0.25rem" }}>Message *</label>
                                <input
                                    className="input"
                                    value={form.message}
                                    onChange={e => setForm(p => ({ ...p, message: e.target.value }))}
                                    placeholder="Log message…"
                                    required
                                />
                            </div>
                            <button
                                type="submit"
                                disabled={saving}
                                style={{
                                    padding: "0.5rem 1rem", borderRadius: 6, border: "none",
                                    background: "#22c55e", color: "#000", fontWeight: 600,
                                    cursor: "pointer", fontSize: "0.8125rem", fontFamily: "inherit",
                                    whiteSpace: "nowrap",
                                }}
                            >
                                {saving ? "Adding…" : "Add"}
                            </button>
                        </form>
                    </div>
                )}

                {/* Log list */}
                <div style={{ flex: 1, overflowY: "auto", padding: "0.5rem 0" }}>
                    {loading ? (
                        <div style={{ display: "flex", justifyContent: "center", padding: "3rem" }}>
                            <OrbitalLoader message="Loading logs…" />
                        </div>
                    ) : logs.length === 0 ? (
                        <div style={{
                            padding: "3rem", textAlign: "center",
                            color: "var(--text-muted)", fontSize: "0.875rem",
                            display: "flex", flexDirection: "column", alignItems: "center", gap: "0.5rem",
                        }}>
                            <Activity size={24} strokeWidth={1.5} />
                            No logs found. Add one above or adjust filters.
                        </div>
                    ) : (
                        <div style={{ display: "flex", flexDirection: "column" }}>
                            {logs.map((log, i) => {
                                const ls = levelStyle(log.level);
                                return (
                                    <div
                                        key={log.id}
                                        style={{
                                            padding: "0.625rem 1.5rem",
                                            display: "flex", alignItems: "flex-start", gap: "1rem",
                                            borderBottom: "1px solid rgba(255,255,255,0.02)",
                                            background: i % 2 === 0 ? "transparent" : "rgba(255,255,255,0.01)",
                                            fontFamily: "JetBrains Mono, monospace",
                                        }}
                                    >
                                        <div style={{
                                            fontSize: "0.75rem", color: "var(--text-muted)",
                                            whiteSpace: "nowrap", flexShrink: 0, paddingTop: "0.1rem",
                                        }}>
                                            {log.timestamp
                                                ? new Date(log.timestamp).toISOString().replace("T", " ").slice(0, 23)
                                                : "—"}
                                        </div>
                                        <div style={{ width: 60, flexShrink: 0 }}>
                                            <span style={{
                                                fontSize: "0.625rem", fontWeight: 700,
                                                padding: "0.15rem 0.4rem", borderRadius: 4,
                                                background: ls.bg, color: ls.color,
                                                display: "inline-block", textAlign: "center", width: "100%",
                                            }}>
                                                {log.level}
                                            </span>
                                        </div>
                                        <div style={{
                                            fontSize: "0.8125rem", color: "var(--text-muted)",
                                            whiteSpace: "nowrap", flexShrink: 0, paddingTop: "0.1rem",
                                        }}>
                                            [{log.service}]
                                        </div>
                                        <div style={{
                                            fontSize: "0.8125rem", color: msgColor(log.level),
                                            wordBreak: "break-all", lineHeight: 1.5, flex: 1,
                                        }}>
                                            {log.message}
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>
            </div>
        </DashboardLayout>
    );
}

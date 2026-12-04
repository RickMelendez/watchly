import React, { useState, useEffect, useCallback } from "react";
import { Circle, CircleCheck, CircleX, Clock, GitBranch, LoaderCircle, Plus, Timer, Trash2, TriangleAlert, X } from "lucide-react";

import DashboardLayout from "./DashboardLayout";
import { Badge, Card, EmptyState, Kpi, KpiRow, Loading } from "./dashboard/kit";
import { getPipelines, getPipelineSummary, addPipeline, deletePipeline } from "../services/api";

const STATUS_TONE = { success: "up", failed: "down", running: "info", cancelled: "neutral" };
const DEFAULT_STAGES = '[{"name":"Build","status":"success"},{"name":"Test","status":"success"},{"name":"Deploy","status":"success"}]';
const EMPTY_FORM = { run_id: "", trigger: "push", commit_message: "", branch: "main", commit_hash: "", author: "", status: "success", duration_seconds: "", stages: DEFAULT_STAGES };

function StepIcon({ status }) {
    if (status === "success") return <CircleCheck size={16} className="pl-step--up" />;
    if (status === "failed") return <CircleX size={16} className="pl-step--down" />;
    if (status === "running") return <LoaderCircle size={16} className="pl-step--info kit-spin" />;
    return <Circle size={16} className="kit-muted" />;
}

function fmtDuration(seconds) {
    if (!seconds) return "—";
    return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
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

export default function PipelinesPage() {
    const [pipelines, setPipelines] = useState([]);
    const [summary, setSummary] = useState({});
    const [loading, setLoading] = useState(true);
    const [showForm, setShowForm] = useState(false);
    const [form, setForm] = useState(EMPTY_FORM);
    const [saving, setSaving] = useState(false);
    const [deletingId, setDeletingId] = useState(null);

    const load = useCallback(async () => {
        setLoading(true);
        try {
            const [pRes, sRes] = await Promise.all([getPipelines(), getPipelineSummary()]);
            setPipelines(pRes.data || []);
            setSummary(sRes.data || {});
        } catch {
            setPipelines([]);
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => { load(); }, [load]);

    const handleAdd = async (e) => {
        e.preventDefault();
        if (!form.run_id) return;
        let stages = [];
        try { stages = JSON.parse(form.stages); } catch { stages = []; }
        setSaving(true);
        try {
            const res = await addPipeline({
                run_id: form.run_id,
                trigger: form.trigger,
                commit_message: form.commit_message,
                branch: form.branch,
                commit_hash: form.commit_hash,
                author: form.author,
                status: form.status,
                stages,
                duration_seconds: parseInt(form.duration_seconds, 10) || 0,
            });
            setPipelines((prev) => [res.data, ...prev]);
            setForm(EMPTY_FORM);
            setShowForm(false);
        } catch { }
        finally { setSaving(false); }
    };

    const handleDelete = async (id) => {
        setDeletingId(id);
        try {
            await deletePipeline(id);
            setPipelines((prev) => prev.filter((p) => p.id !== id));
        } catch { }
        finally { setDeletingId(null); }
    };

    const setField = (field) => (e) => setForm((p) => ({ ...p, [field]: e.target.value }));

    return (
        <DashboardLayout pageTitle="Pipelines" subtitle="Build and deployment workflow runs"
                         onRefresh={load} refreshing={loading}
                         actions={
                             <button className={`btn ${showForm ? "btn--secondary" : "btn--primary"}`} onClick={() => setShowForm((v) => !v)}>
                                 {showForm ? <X size={14} /> : <Plus size={14} />}
                                 {showForm ? "Cancel" : "Log run"}
                             </button>
                         }>
            <KpiRow>
                <Kpi icon={GitBranch} label="Runs" value={summary.total ?? 0} note="All time" />
                <Kpi icon={CircleCheck} label="Success rate" value={`${summary.success_rate ?? 0}%`} />
                <Kpi icon={TriangleAlert} label="Failed" value={summary.failed ?? 0} tone={summary.failed ? "down" : undefined} />
                <Kpi icon={Timer} label="Average duration" value={fmtDuration(summary.avg_duration_seconds)} />
            </KpiRow>

            {showForm && (
                <Card title="Log a run" icon={Plus}>
                    <form onSubmit={handleAdd} className="kit-form">
                        <label>Run ID<input className="input" value={form.run_id} onChange={setField("run_id")} placeholder="run-4821" required /></label>
                        <label>Trigger
                            <select className="input" value={form.trigger} onChange={setField("trigger")}>
                                <option value="push">Push</option>
                                <option value="pr">Pull request</option>
                                <option value="manual">Manual</option>
                                <option value="schedule">Schedule</option>
                            </select>
                        </label>
                        <label>Status
                            <select className="input" value={form.status} onChange={setField("status")}>
                                <option value="success">Success</option>
                                <option value="failed">Failed</option>
                                <option value="running">Running</option>
                                <option value="cancelled">Cancelled</option>
                            </select>
                        </label>
                        <label>Commit message<input className="input" value={form.commit_message} onChange={setField("commit_message")} placeholder="feat: add real-time metrics" /></label>
                        <label>Branch<input className="input" value={form.branch} onChange={setField("branch")} placeholder="main" /></label>
                        <label>Author<input className="input" value={form.author} onChange={setField("author")} placeholder="Sarah Kim" /></label>
                        <label>Duration (seconds)<input className="input" type="number" value={form.duration_seconds} onChange={setField("duration_seconds")} placeholder="272" /></label>
                        <label>Stages (JSON)<input className="input kit-mono" value={form.stages} onChange={setField("stages")} /></label>
                        <button type="submit" className="btn btn--primary" disabled={saving}>{saving ? "Saving…" : "Save run"}</button>
                    </form>
                </Card>
            )}

            <Card title="Recent runs" icon={GitBranch} meta={pipelines.length}>
                {loading && pipelines.length === 0 ? (
                    <Loading text="Loading pipelines…" />
                ) : pipelines.length === 0 ? (
                    <EmptyState icon={GitBranch} title="No pipeline runs yet" text="Log a run, or send one from your CI with the API." />
                ) : (
                    <ul className="kit-list">
                        {pipelines.map((pipeline) => {
                            const stages = Array.isArray(pipeline.stages) ? pipeline.stages : [];
                            return (
                                <li key={pipeline.id}>
                                    <Badge tone={STATUS_TONE[pipeline.status] || "neutral"}>{pipeline.status}</Badge>
                                    <div className="kit-list__main">
                                        <div className="kit-list__title">{pipeline.commit_message || pipeline.run_id}</div>
                                        <div className="kit-list__text">
                                            <span className="kit-mono">{pipeline.run_id}</span> · {pipeline.trigger} · <span className="kit-mono">{pipeline.branch}</span>
                                            {pipeline.commit_hash && <> · <span className="kit-mono">{pipeline.commit_hash.slice(0, 7)}</span></>}
                                            {pipeline.author && <> · {pipeline.author}</>}
                                        </div>
                                    </div>
                                    {stages.length > 0 && (
                                        <ol className="pl-stages">
                                            {stages.map((step, idx) => (
                                                <li key={idx} title={`${step.name}: ${step.status}`}><StepIcon status={step.status} />{step.name}</li>
                                            ))}
                                        </ol>
                                    )}
                                    <div className="kit-list__side">
                                        <span className="kit-inline kit-num"><Clock size={12} />{fmtDuration(pipeline.duration_seconds)}</span>
                                        <span>{timeAgo(pipeline.timestamp)}</span>
                                        <button className="btn btn--ghost btn--icon btn--sm" onClick={() => handleDelete(pipeline.id)}
                                                disabled={deletingId === pipeline.id} aria-label={`Delete run ${pipeline.run_id}`}>
                                            <Trash2 size={14} />
                                        </button>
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

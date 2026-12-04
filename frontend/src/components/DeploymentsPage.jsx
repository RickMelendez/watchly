import React, { useState, useEffect, useCallback } from "react";
import { CircleCheck, Plus, Rocket, Timer, Trash2, TriangleAlert, X } from "lucide-react";

import DashboardLayout from "./DashboardLayout";
import { Badge, Card, EmptyState, Kpi, KpiRow, Loading } from "./dashboard/kit";
import { getDeployments, getDeploymentSummary, addDeployment, deleteDeployment } from "../services/api";

const STATUS = {
    success: { tone: "up", label: "Success" },
    in_progress: { tone: "warn", label: "In progress" },
    failed: { tone: "down", label: "Failed" },
};
const ENV_TONE = { production: "up", staging: "info" };
const EMPTY_FORM = { service: "", version: "", branch: "main", environment: "production", deployed_by: "", commit_hash: "", duration_seconds: "" };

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

export default function DeploymentsPage() {
    const [deployments, setDeployments] = useState([]);
    const [summary, setSummary] = useState({});
    const [loading, setLoading] = useState(true);
    const [showForm, setShowForm] = useState(false);
    const [form, setForm] = useState(EMPTY_FORM);
    const [saving, setSaving] = useState(false);
    const [deletingId, setDeletingId] = useState(null);

    const load = useCallback(async () => {
        setLoading(true);
        try {
            const [dRes, sRes] = await Promise.all([getDeployments(), getDeploymentSummary()]);
            setDeployments(dRes.data || []);
            setSummary(sRes.data || {});
        } catch {
            setDeployments([]);
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => { load(); }, [load]);

    const handleAdd = async (e) => {
        e.preventDefault();
        if (!form.service || !form.version) return;
        setSaving(true);
        try {
            const res = await addDeployment({
                service: form.service,
                version: form.version,
                branch: form.branch,
                environment: form.environment,
                deployed_by: form.deployed_by,
                commit_hash: form.commit_hash,
                duration_seconds: parseInt(form.duration_seconds, 10) || 0,
                status: "success",
            });
            setDeployments((prev) => [res.data, ...prev]);
            setForm(EMPTY_FORM);
            setShowForm(false);
        } catch { }
        finally { setSaving(false); }
    };

    const handleDelete = async (id) => {
        setDeletingId(id);
        try {
            await deleteDeployment(id);
            setDeployments((prev) => prev.filter((d) => d.id !== id));
        } catch { }
        finally { setDeletingId(null); }
    };

    const setField = (field) => (e) => setForm((p) => ({ ...p, [field]: e.target.value }));
    const successRate = summary.total > 0 ? ((summary.success / summary.total) * 100).toFixed(1) : "0.0";

    return (
        <DashboardLayout pageTitle="Deployments" subtitle="Service releases across environments"
                         onRefresh={load} refreshing={loading}
                         actions={
                             <button className={`btn ${showForm ? "btn--secondary" : "btn--primary"}`} onClick={() => setShowForm((v) => !v)}>
                                 {showForm ? <X size={14} /> : <Plus size={14} />}
                                 {showForm ? "Cancel" : "Log deployment"}
                             </button>
                         }>
            <KpiRow>
                <Kpi icon={Rocket} label="Deploys" value={summary.total ?? 0} note="All time" />
                <Kpi icon={CircleCheck} label="Success rate" value={`${successRate}%`} />
                <Kpi icon={Timer} label="Average duration" value={fmtDuration(summary.avg_duration_seconds)} />
                <Kpi icon={TriangleAlert} label="Failed" value={summary.failed ?? 0} tone={summary.failed ? "down" : undefined} />
            </KpiRow>

            {showForm && (
                <Card title="Log a deployment" icon={Plus}>
                    <form onSubmit={handleAdd} className="kit-form">
                        <label>Service<input className="input" value={form.service} onChange={setField("service")} placeholder="api-gateway" required /></label>
                        <label>Version<input className="input" value={form.version} onChange={setField("version")} placeholder="v2.14.0" required /></label>
                        <label>Branch<input className="input" value={form.branch} onChange={setField("branch")} placeholder="main" /></label>
                        <label>Environment
                            <select className="input" value={form.environment} onChange={setField("environment")}>
                                <option value="production">Production</option>
                                <option value="staging">Staging</option>
                                <option value="dev">Dev</option>
                            </select>
                        </label>
                        <label>Deployed by<input className="input" value={form.deployed_by} onChange={setField("deployed_by")} placeholder="Your name" /></label>
                        <label>Duration (seconds)<input className="input" type="number" value={form.duration_seconds} onChange={setField("duration_seconds")} placeholder="204" /></label>
                        <button type="submit" className="btn btn--primary" disabled={saving}>{saving ? "Saving…" : "Save deployment"}</button>
                    </form>
                </Card>
            )}

            <Card title="Deployment history" icon={Rocket} meta={deployments.length}>
                {loading && deployments.length === 0 ? (
                    <Loading text="Loading deployments…" />
                ) : deployments.length === 0 ? (
                    <EmptyState icon={Rocket} title="No deployments yet" text="Log a deployment, or send one from your CI with the API." />
                ) : (
                    <div className="kit-table-wrap">
                        <table>
                            <thead>
                                <tr>
                                    <th>Status</th>
                                    <th>Service</th>
                                    <th>Version</th>
                                    <th>Environment</th>
                                    <th>Duration</th>
                                    <th>Deployed by</th>
                                    <th>When</th>
                                    <th className="kit-right"><span className="sr-only">Actions</span></th>
                                </tr>
                            </thead>
                            <tbody>
                                {deployments.map((d) => {
                                    const status = STATUS[d.status] || { tone: "neutral", label: d.status };
                                    return (
                                        <tr key={d.id}>
                                            <td><Badge tone={status.tone}>{status.label}</Badge></td>
                                            <td>
                                                <span className="kit-strong">{d.service}</span>
                                                <span className="kit-sub kit-mono">{d.branch}</span>
                                            </td>
                                            <td className="kit-mono">
                                                {d.version}
                                                {d.commit_hash && <span className="kit-muted"> · {d.commit_hash.slice(0, 7)}</span>}
                                            </td>
                                            <td><Badge tone={ENV_TONE[d.environment] || "neutral"}>{d.environment}</Badge></td>
                                            <td className="kit-num">{fmtDuration(d.duration_seconds)}</td>
                                            <td className="kit-muted">{d.deployed_by || "—"}</td>
                                            <td className="kit-muted">{timeAgo(d.timestamp)}</td>
                                            <td className="kit-right">
                                                <button className="btn btn--ghost btn--icon btn--sm" onClick={() => handleDelete(d.id)}
                                                        disabled={deletingId === d.id} aria-label={`Delete deployment of ${d.service}`}>
                                                    <Trash2 size={14} />
                                                </button>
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

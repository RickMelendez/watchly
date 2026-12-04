import React, { useState, useEffect, useCallback } from "react";
import { CircleCheck, Plus, ShieldAlert, ShieldCheck, Trash2, TriangleAlert, X } from "lucide-react";

import DashboardLayout from "./DashboardLayout";
import { Badge, Card, EmptyState, Kpi, KpiRow, Loading } from "./dashboard/kit";
import { getSecurityFindings, getSecuritySummary, addSecurityFinding, updateSecurityFinding, deleteSecurityFinding } from "../services/api";

const SEVERITY_TONE = { critical: "down", high: "warn", medium: "info", low: "neutral" };
const EMPTY_FORM = { severity: "medium", vulnerability: "", resource: "", status: "open" };

function timeAgo(ts) {
    if (!ts) return "—";
    const diff = Math.floor((Date.now() - new Date(ts)) / 1000);
    if (diff < 3600) return `${Math.floor(diff / 60)} min ago`;
    if (diff < 86400) return `${Math.floor(diff / 3600)} h ago`;
    return `${Math.floor(diff / 86400)} d ago`;
}

function scoreGrade(score) {
    if (score >= 95) return "A+";
    if (score >= 90) return "A";
    if (score >= 80) return "B";
    if (score >= 70) return "C";
    return "D";
}

export default function SecurityPage() {
    const [findings, setFindings] = useState([]);
    const [summary, setSummary] = useState({ score: 100 });
    const [loading, setLoading] = useState(true);
    const [showForm, setShowForm] = useState(false);
    const [form, setForm] = useState(EMPTY_FORM);
    const [saving, setSaving] = useState(false);
    const [deletingId, setDeletingId] = useState(null);

    const load = useCallback(async () => {
        setLoading(true);
        try {
            const [fRes, sRes] = await Promise.all([getSecurityFindings(), getSecuritySummary()]);
            setFindings(fRes.data || []);
            setSummary(sRes.data || {});
        } catch {
            setFindings([]);
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => { load(); }, [load]);

    const handleAdd = async (e) => {
        e.preventDefault();
        if (!form.vulnerability) return;
        setSaving(true);
        try {
            const res = await addSecurityFinding(form);
            setFindings((prev) => [res.data, ...prev]);
            setForm(EMPTY_FORM);
            setShowForm(false);
            load();
        } catch { }
        finally { setSaving(false); }
    };

    const handleStatusChange = async (id, newStatus) => {
        try {
            await updateSecurityFinding(id, { status: newStatus });
            setFindings((prev) => prev.map((f) => f.id === id ? { ...f, status: newStatus } : f));
            load();
        } catch { }
    };

    const handleDelete = async (id) => {
        setDeletingId(id);
        try {
            await deleteSecurityFinding(id);
            setFindings((prev) => prev.filter((f) => f.id !== id));
            load();
        } catch { }
        finally { setDeletingId(null); }
    };

    const setField = (field) => (e) => setForm((p) => ({ ...p, [field]: e.target.value }));
    const score = summary.score ?? 100;
    const scoreTone = score >= 90 ? undefined : score >= 70 ? "warn" : "down";

    return (
        <DashboardLayout pageTitle="Security" subtitle="Vulnerability findings and your security score"
                         onRefresh={load} refreshing={loading}
                         actions={
                             <button className={`btn ${showForm ? "btn--secondary" : "btn--primary"}`} onClick={() => setShowForm((v) => !v)}>
                                 {showForm ? <X size={14} /> : <Plus size={14} />}
                                 {showForm ? "Cancel" : "Add finding"}
                             </button>
                         }>
            <KpiRow>
                <Kpi icon={ShieldCheck} label="Security score" value={`${scoreGrade(score)} · ${score}`} tone={scoreTone} note="Out of 100" />
                <Kpi icon={ShieldAlert} label="Open findings" value={summary.open ?? 0} tone={summary.open ? "warn" : undefined}
                     note={`${summary.critical ?? 0} critical, ${summary.high ?? 0} high`} />
                <Kpi icon={TriangleAlert} label="Medium and low" value={(summary.medium ?? 0) + (summary.low ?? 0)} />
                <Kpi icon={CircleCheck} label="Resolved" value={summary.resolved ?? 0} note={`${summary.total ?? 0} in total`} />
            </KpiRow>

            {showForm && (
                <Card title="Add a finding" icon={Plus}>
                    <form onSubmit={handleAdd} className="kit-form">
                        <label>Vulnerability<input className="input" value={form.vulnerability} onChange={setField("vulnerability")} placeholder="Outdated OpenSSL (CVE-2023-1245)" required /></label>
                        <label>Severity
                            <select className="input" value={form.severity} onChange={setField("severity")}>
                                <option value="critical">Critical</option>
                                <option value="high">High</option>
                                <option value="medium">Medium</option>
                                <option value="low">Low</option>
                            </select>
                        </label>
                        <label>Resource<input className="input" value={form.resource} onChange={setField("resource")} placeholder="container/api-gateway" /></label>
                        <label>Status
                            <select className="input" value={form.status} onChange={setField("status")}>
                                <option value="open">Open</option>
                                <option value="in_progress">In progress</option>
                                <option value="resolved">Resolved</option>
                            </select>
                        </label>
                        <button type="submit" className="btn btn--primary" disabled={saving}>{saving ? "Saving…" : "Add finding"}</button>
                    </form>
                </Card>
            )}

            <Card title="Findings" icon={ShieldCheck} meta={findings.length}>
                {loading && findings.length === 0 ? (
                    <Loading text="Loading findings…" />
                ) : findings.length === 0 ? (
                    <EmptyState icon={ShieldCheck} title="No security findings" text="Findings you add or import show up here." />
                ) : (
                    <div className="kit-table-wrap">
                        <table>
                            <thead>
                                <tr>
                                    <th>Severity</th>
                                    <th>Vulnerability</th>
                                    <th>Resource</th>
                                    <th>Status</th>
                                    <th>Detected</th>
                                    <th className="kit-right"><span className="sr-only">Actions</span></th>
                                </tr>
                            </thead>
                            <tbody>
                                {findings.map((f) => (
                                    <tr key={f.id}>
                                        <td><Badge tone={SEVERITY_TONE[f.severity] || "neutral"}>{f.severity}</Badge></td>
                                        <td className="kit-strong">{f.vulnerability}</td>
                                        <td className="kit-mono kit-muted">{f.resource || "—"}</td>
                                        <td>
                                            <select className="input kit-select-sm" value={f.status} aria-label={`Status of ${f.vulnerability}`}
                                                    onChange={(e) => handleStatusChange(f.id, e.target.value)}>
                                                <option value="open">Open</option>
                                                <option value="in_progress">In progress</option>
                                                <option value="resolved">Resolved</option>
                                            </select>
                                        </td>
                                        <td className="kit-muted">{timeAgo(f.detected_at)}</td>
                                        <td className="kit-right">
                                            <button className="btn btn--ghost btn--icon btn--sm" onClick={() => handleDelete(f.id)}
                                                    disabled={deletingId === f.id} aria-label={`Delete finding ${f.vulnerability}`}>
                                                <Trash2 size={14} />
                                            </button>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </Card>
        </DashboardLayout>
    );
}

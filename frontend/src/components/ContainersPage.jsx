import React, { useState, useEffect, useCallback } from "react";
import { Box, Cpu, Play, Plus, Square, Trash2, X } from "lucide-react";

import DashboardLayout from "./DashboardLayout";
import { Badge, Card, EmptyState, Kpi, KpiRow, Loading } from "./dashboard/kit";
import { getContainers, getContainerSummary, addContainer, deleteContainer } from "../services/api";

const STATUS_TONE = { running: "up", stopped: "neutral", error: "down" };
const DEFAULT_MEMORY_MB = 512;
const EMPTY_FORM = { name: "", image: "", ports: "", memory_limit: String(DEFAULT_MEMORY_MB) };

function uptimeStr(startedAt) {
    if (!startedAt) return "—";
    const diff = Math.floor((Date.now() - new Date(startedAt)) / 1000);
    return `${Math.floor(diff / 86400)}d ${Math.floor((diff % 86400) / 3600)}h`;
}

export default function ContainersPage() {
    const [containers, setContainers] = useState([]);
    const [summary, setSummary] = useState({});
    const [loading, setLoading] = useState(true);
    const [showForm, setShowForm] = useState(false);
    const [form, setForm] = useState(EMPTY_FORM);
    const [saving, setSaving] = useState(false);
    const [deletingId, setDeletingId] = useState(null);

    const load = useCallback(async () => {
        setLoading(true);
        try {
            const [cRes, sRes] = await Promise.all([getContainers(), getContainerSummary()]);
            setContainers(cRes.data || []);
            setSummary(sRes.data || {});
        } catch {
            setContainers([]);
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => { load(); }, [load]);

    const handleAdd = async (e) => {
        e.preventDefault();
        if (!form.name || !form.image) return;
        setSaving(true);
        try {
            const res = await addContainer({
                name: form.name,
                image: form.image,
                ports: form.ports,
                memory_limit: parseInt(form.memory_limit, 10) || DEFAULT_MEMORY_MB,
                status: "running",
            });
            setContainers((prev) => [res.data, ...prev]);
            setSummary((prev) => ({ ...prev, total: (prev.total || 0) + 1, running: (prev.running || 0) + 1 }));
            setForm(EMPTY_FORM);
            setShowForm(false);
        } catch { }
        finally { setSaving(false); }
    };

    const handleDelete = async (id) => {
        setDeletingId(id);
        try {
            await deleteContainer(id);
            setContainers((prev) => prev.filter((c) => c.id !== id));
        } catch { }
        finally { setDeletingId(null); }
    };

    const setField = (field) => (e) => setForm((p) => ({ ...p, [field]: e.target.value }));
    const notRunning = (summary.stopped ?? 0) + (summary.error ?? 0);

    return (
        <DashboardLayout pageTitle="Containers" subtitle="Running containers and their resource use"
                         onRefresh={load} refreshing={loading}
                         actions={
                             <button className={`btn ${showForm ? "btn--secondary" : "btn--primary"}`} onClick={() => setShowForm((v) => !v)}>
                                 {showForm ? <X size={14} /> : <Plus size={14} />}
                                 {showForm ? "Cancel" : "Add container"}
                             </button>
                         }>
            <KpiRow>
                <Kpi icon={Box} label="Containers" value={summary.total ?? 0} />
                <Kpi icon={Play} label="Running" value={summary.running ?? 0} />
                <Kpi icon={Square} label="Stopped or failing" value={notRunning} tone={summary.error ? "down" : undefined} />
                <Kpi icon={Cpu} label="Average CPU" value={`${summary.avg_cpu ?? 0}%`} />
            </KpiRow>

            {showForm && (
                <Card title="Add a container" icon={Plus}>
                    <form onSubmit={handleAdd} className="kit-form">
                        <label>Name<input className="input" value={form.name} onChange={setField("name")} placeholder="api-gateway" required /></label>
                        <label>Image<input className="input" value={form.image} onChange={setField("image")} placeholder="nginx:1.25-alpine" required /></label>
                        <label>Ports<input className="input" value={form.ports} onChange={setField("ports")} placeholder="8080:80" /></label>
                        <label>Memory limit (MB)<input className="input" type="number" value={form.memory_limit} onChange={setField("memory_limit")} /></label>
                        <button type="submit" className="btn btn--primary" disabled={saving}>{saving ? "Adding…" : "Add container"}</button>
                    </form>
                </Card>
            )}

            <Card title="Container instances" icon={Box} meta={containers.length}>
                {loading && containers.length === 0 ? (
                    <Loading text="Loading containers…" />
                ) : containers.length === 0 ? (
                    <EmptyState icon={Box} title="No containers yet" text="Add a container, or report one from your host with the API." />
                ) : (
                    <div className="kit-table-wrap">
                        <table>
                            <thead>
                                <tr>
                                    <th>Status</th>
                                    <th>Container</th>
                                    <th>CPU</th>
                                    <th>Memory</th>
                                    <th>Ports</th>
                                    <th>Uptime</th>
                                    <th className="kit-right"><span className="sr-only">Actions</span></th>
                                </tr>
                            </thead>
                            <tbody>
                                {containers.map((c) => (
                                    <tr key={c.id}>
                                        <td><Badge tone={STATUS_TONE[c.status] || "neutral"}>{c.status}</Badge></td>
                                        <td>
                                            <span className="kit-strong">{c.name}</span>
                                            <span className="kit-sub kit-mono">{c.image}</span>
                                        </td>
                                        <td className="kit-num">{c.cpu_percent}%</td>
                                        <td className="kit-num">{c.memory_used} <span className="kit-muted">/ {c.memory_limit} MB</span></td>
                                        <td className="kit-mono kit-muted">{c.ports || "—"}</td>
                                        <td className="kit-num kit-muted">{uptimeStr(c.started_at)}</td>
                                        <td className="kit-right">
                                            <button className="btn btn--ghost btn--icon btn--sm" onClick={() => handleDelete(c.id)}
                                                    disabled={deletingId === c.id} aria-label={`Delete container ${c.name}`}>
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

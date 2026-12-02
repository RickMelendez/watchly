import { useCallback, useEffect, useState } from "react";
import {
  Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import DashboardLayout from "../DashboardLayout";
import ProjectPicker, { selectStyle } from "./ProjectPicker";
import { getProjectFilters, getProjectTraffic } from "../../services/api";

const WINDOWS = [
  { minutes: 15, label: "15 min" },
  { minutes: 60, label: "1 hour" },
  { minutes: 360, label: "6 hours" },
  { minutes: 1440, label: "24 hours" },
  { minutes: 10080, label: "7 days" },
];
const REFRESH_MS = 15000;
const MONO = "JetBrains Mono, monospace";
const OK_COLOR = "#22c55e";
const ERROR_COLOR = "#ef4444";
const LATENCY_COLORS = { p50_ms: "#0EA5E9", p95_ms: "#F59E0B", p99_ms: "#ef4444" };

const fmtMs = (v) => (v == null ? "—" : `${v} ms`);
const fmtTime = (iso, minutes) => {
  const d = new Date(iso);
  return minutes > 1440
    ? d.toLocaleDateString([], { month: "short", day: "numeric", hour: "2-digit" })
    : d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
};

/** Real request traffic of a customer app, from the server spans its OpenTelemetry exporter sends. */
export default function TrafficPage() {
  const [project, setProject] = useState(null);
  const [minutes, setMinutes] = useState(60);
  const [service, setService] = useState("");
  const [environment, setEnvironment] = useState("");
  const [synthetic, setSynthetic] = useState("exclude");
  const [filters, setFilters] = useState({ services: [], environments: [] });
  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    if (!project) return;
    setRefreshing(true);
    try {
      const params = { minutes, synthetic, ...(service && { service }), ...(environment && { environment }) };
      const [traffic, options] = await Promise.all([
        getProjectTraffic(project.id, params),
        getProjectFilters(project.id),
      ]);
      setData(traffic.data);
      setFilters(options.data);
      setLoadError("");
    } catch (err) {
      // Without this the page kept the project picker and silently drew no panels.
      setLoadError(err.response?.data?.error || err.message || "Could not load traffic");
    } finally {
      setRefreshing(false);
    }
  }, [project, minutes, service, environment, synthetic]);

  useEffect(() => {
    load();
    const timer = setInterval(load, REFRESH_MS);
    return () => clearInterval(timer);
  }, [load]);

  const totals = data?.totals;
  const neverReceived = data?.project?.state === "never_received";
  const series = (data?.series || []).map((b) => ({ ...b, ok: b.requests - b.errors, label: fmtTime(b.t, minutes) }));

  return (
    <DashboardLayout pageTitle="Traffic" onRefresh={load} refreshing={refreshing}>
      <ProjectPicker onChange={setProject} />

      {project && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: "0.75rem", marginBottom: "1.5rem" }}>
          <select style={selectStyle} value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} aria-label="Time range">
            {WINDOWS.map((w) => <option key={w.minutes} value={w.minutes}>Last {w.label}</option>)}
          </select>
          <select style={selectStyle} value={service} onChange={(e) => setService(e.target.value)} aria-label="Service">
            <option value="">All services</option>
            {filters.services.map((s) => <option key={s}>{s}</option>)}
          </select>
          <select style={selectStyle} value={environment} onChange={(e) => setEnvironment(e.target.value)} aria-label="Environment">
            <option value="">All environments</option>
            {filters.environments.map((e) => <option key={e}>{e}</option>)}
          </select>
          <select style={selectStyle} value={synthetic} onChange={(e) => setSynthetic(e.target.value)} aria-label="Synthetic checks">
            <option value="exclude">Real traffic only</option>
            <option value="include">Real traffic + Watchly checks</option>
            <option value="only">Watchly checks only</option>
          </select>
        </div>
      )}

      {project && loadError && (
        <Panel title="Traffic could not be loaded" subtitle={loadError}>
          <button className="btn-ghost" onClick={load} style={{ padding: "0.3rem 0.6rem" }}>Try again</button>
        </Panel>
      )}
      {project && !totals && !loadError && <Empty text="Loading traffic…" />}

      {neverReceived && (
        <Panel title="No telemetry received yet"
               subtitle="This project has never received a span, so there is nothing to chart. It is not the same as an app with no traffic.">
          <div style={{ fontSize: "0.8125rem", color: "var(--text-secondary)" }}>
            Point your app's OpenTelemetry exporter at this project (use <strong>New key</strong> above to get the
            settings). The charts appear with the first request it reports.
          </div>
        </Panel>
      )}

      {totals && !neverReceived && (
        <>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: "1rem", marginBottom: "1.5rem" }}>
            <Kpi label="Requests" value={totals.requests.toLocaleString()} />
            <Kpi label="Errors" value={totals.errors.toLocaleString()}
                 hint={totals.error_rate == null ? "no requests" : `${totals.error_rate}% of requests`}
                 color={totals.errors ? ERROR_COLOR : undefined} />
            <Kpi label="p50 / p95 / p99" value={totals.p95_ms == null ? "—" : `${totals.p95_ms} ms`}
                 hint={totals.p50_ms == null ? "no requests" : `p50 ${totals.p50_ms} · p99 ${totals.p99_ms} ms`} />
            <Audience totals={totals} />
          </div>

          <Panel title="Requests per interval" subtitle={`${data.bucket_seconds} s buckets · errors in red`}>
            <ResponsiveContainer width="100%" height={220}>
              <BarChart data={series}>
                <CartesianGrid stroke="var(--border)" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: "#888" }} minTickGap={24} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "#888" }} width={40} />
                <Tooltip contentStyle={tooltipStyle} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="ok" name="OK" stackId="r" fill={OK_COLOR} isAnimationActive={false} />
                <Bar dataKey="errors" name="Errors" stackId="r" fill={ERROR_COLOR} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </Panel>

          <Panel title="Latency" subtitle="Empty intervals have no requests, so no latency is drawn">
            <ResponsiveContainer width="100%" height={220}>
              <LineChart data={series}>
                <CartesianGrid stroke="var(--border)" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: "#888" }} minTickGap={24} />
                <YAxis unit=" ms" tick={{ fontSize: 11, fill: "#888" }} width={64} />
                <Tooltip contentStyle={tooltipStyle} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                {Object.entries(LATENCY_COLORS).map(([key, color]) => (
                  <Line key={key} dataKey={key} name={key.replace("_ms", "")} stroke={color}
                        dot={false} connectNulls={false} isAnimationActive={false} />
                ))}
              </LineChart>
            </ResponsiveContainer>
          </Panel>

          <div style={{ display: "grid", gridTemplateColumns: "minmax(200px, 1fr) 3fr", gap: "1rem" }}>
            <Panel title="Status codes">
              {Object.keys(data.status_codes).length === 0 && <Empty text="No requests in this range" />}
              {Object.entries(data.status_codes).map(([code, count]) => (
                <div key={code} style={{ display: "flex", justifyContent: "space-between", fontFamily: MONO, fontSize: "0.8125rem", padding: "0.3rem 0" }}>
                  <span style={{ color: Number(code) >= 500 ? ERROR_COLOR : Number(code) >= 400 ? "#F59E0B" : "var(--text-primary)" }}>{code}</span>
                  <span>{count.toLocaleString()}</span>
                </div>
              ))}
            </Panel>
            <Panel title="Routes" subtitle="Grouped by route template">
              {data.routes.length === 0 ? <Empty text="No requests in this range" /> : (
                <div style={{ overflowX: "auto" }}>
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Route</th>
                        <th style={{ textAlign: "right" }}>Requests</th>
                        <th style={{ textAlign: "right" }}>Errors</th>
                        <th style={{ textAlign: "right" }}>p50</th>
                        <th style={{ textAlign: "right" }}>p95</th>
                        <th style={{ textAlign: "right" }}>p99</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.routes.map((r) => (
                        <tr key={`${r.method} ${r.route}`}>
                          <td style={{ fontFamily: MONO, fontSize: "0.8rem" }}>{r.method} {r.route}</td>
                          <td style={{ textAlign: "right", fontFamily: MONO }}>{r.requests}</td>
                          <td style={{ textAlign: "right", fontFamily: MONO, color: r.errors ? ERROR_COLOR : "inherit" }}>{r.errors}</td>
                          <td style={{ textAlign: "right", fontFamily: MONO }}>{fmtMs(r.p50_ms)}</td>
                          <td style={{ textAlign: "right", fontFamily: MONO }}>{fmtMs(r.p95_ms)}</td>
                          <td style={{ textAlign: "right", fontFamily: MONO }}>{fmtMs(r.p99_ms)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Panel>
          </div>
        </>
      )}
    </DashboardLayout>
  );
}

/** Distinct accounts when the app sends enduser.id, sessions when it only sends session.id, else unavailable. */
function Audience({ totals }) {
  if (totals.identity === "accounts") {
    return <Kpi label="Users" value={totals.users} hint="distinct accounts, pseudonymous" />;
  }
  if (totals.identity === "sessions") {
    return <Kpi label="Sessions" value={totals.sessions} hint="the app reports sessions, not accounts" />;
  }
  return <Kpi label="Users" value="Not available" hint="the app sends no enduser.id or session.id" />;
}

function Kpi({ label, value, hint, color }) {
  return (
    <div className="surface" style={{ padding: "1.25rem" }}>
      <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", marginBottom: "0.35rem" }}>{label}</div>
      <div style={{ fontSize: "1.5rem", fontWeight: 700, fontFamily: MONO, color: color || "var(--text-primary)" }}>{value}</div>
      {hint && <div style={{ fontSize: "0.7rem", color: "var(--text-secondary)", marginTop: "0.25rem" }}>{hint}</div>}
    </div>
  );
}

export function Panel({ title, subtitle, children }) {
  return (
    <div className="surface" style={{ padding: "1.25rem", marginBottom: "1rem" }}>
      <div style={{ marginBottom: "1rem" }}>
        <h3 style={{ margin: 0, fontSize: "0.9375rem", fontWeight: 600 }}>{title}</h3>
        {subtitle && <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", marginTop: 2 }}>{subtitle}</div>}
      </div>
      {children}
    </div>
  );
}

export function Empty({ text }) {
  return <div style={{ fontSize: "0.8125rem", color: "var(--text-muted)", padding: "0.5rem 0" }}>{text}</div>;
}

const tooltipStyle = { background: "#111", border: "1px solid #27272A", fontSize: 12 };

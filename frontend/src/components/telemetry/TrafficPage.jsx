import { useCallback, useEffect, useState } from "react";
import {
  Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import { ChartColumn, Hash, Route, Timer, TriangleAlert, Users } from "lucide-react";

import DashboardLayout from "../DashboardLayout";
import { Card, EmptyState, Kpi, KpiRow, Loading } from "../dashboard/kit";
import ProjectPicker, { selectStyle } from "./ProjectPicker";
import "../overview.css";
import "./telemetry.css";
import { getProjectFilters, getProjectTraffic } from "../../services/api";

const WINDOWS = [
  { minutes: 15, label: "15 min" },
  { minutes: 60, label: "1 hour" },
  { minutes: 360, label: "6 hours" },
  { minutes: 1440, label: "24 hours" },
  { minutes: 10080, label: "7 days" },
];
const REFRESH_MS = 15000;
const INK = "#0E1430";
const ERROR_COLOR = "#D64545";
const LATENCY_COLORS = { p50_ms: INK, p95_ms: "#E08A00", p99_ms: ERROR_COLOR };
const AXIS_TICK = { fontSize: 11, fill: "var(--text-muted)" };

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

  const load = useCallback(async () => {
    if (!project) return;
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
    <DashboardLayout pageTitle="Traffic" subtitle="Real request traffic your apps report through OpenTelemetry" onRefresh={project ? load : undefined}>
      <ProjectPicker onChange={setProject} />

      {project && (
        <div className="tr-filters">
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
        <Card>
          <EmptyState icon={TriangleAlert} title="Traffic could not be loaded" text={loadError}>
            <button className="btn btn--secondary" onClick={load}>Try again</button>
          </EmptyState>
        </Card>
      )}
      {project && !totals && !loadError && <Card><Loading text="Loading traffic…" /></Card>}

      {neverReceived && (
        <Panel title="No telemetry received yet"
               subtitle="This project has never received a span, so there is nothing to chart. It is not the same as an app with no traffic.">
          <div className="kit-muted">
            Point your app's OpenTelemetry exporter at this project (use <strong>New key</strong> above to get the
            settings). The charts appear with the first request it reports.
          </div>
        </Panel>
      )}

      {totals && !neverReceived && (
        <>
          <KpiRow>
            <Kpi icon={ChartColumn} label="Requests" value={totals.requests.toLocaleString()} />
            <Kpi icon={TriangleAlert} label="Errors" value={totals.errors.toLocaleString()}
                 note={totals.error_rate == null ? "No requests" : `${totals.error_rate}% of requests`}
                 tone={totals.errors ? "down" : undefined} />
            <Kpi icon={Timer} label="p95 latency" value={totals.p95_ms == null ? "—" : `${totals.p95_ms} ms`}
                 note={totals.p50_ms == null ? "No requests" : `p50 ${totals.p50_ms} · p99 ${totals.p99_ms} ms`} />
            <Audience totals={totals} />
          </KpiRow>

          <Panel title="Requests per interval" icon={ChartColumn} subtitle={`${data.bucket_seconds} s buckets · errors in red`}>
            <ResponsiveContainer width="100%" height={220}>
              <BarChart data={series}>
                <CartesianGrid stroke="var(--border-subtle)" vertical={false} />
                <XAxis dataKey="label" tick={AXIS_TICK} axisLine={false} tickLine={false} minTickGap={24} />
                <YAxis allowDecimals={false} tick={AXIS_TICK} axisLine={false} tickLine={false} width={40} />
                <Tooltip contentStyle={tooltipStyle} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="ok" name="OK" stackId="r" fill={INK} isAnimationActive={false} />
                <Bar dataKey="errors" name="Errors" stackId="r" fill={ERROR_COLOR} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </Panel>

          <Panel title="Latency" icon={Timer} subtitle="Empty intervals have no requests, so no latency is drawn">
            <ResponsiveContainer width="100%" height={220}>
              <LineChart data={series}>
                <CartesianGrid stroke="var(--border-subtle)" vertical={false} />
                <XAxis dataKey="label" tick={AXIS_TICK} axisLine={false} tickLine={false} minTickGap={24} />
                <YAxis unit=" ms" tick={AXIS_TICK} axisLine={false} tickLine={false} width={64} />
                <Tooltip contentStyle={tooltipStyle} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                {Object.entries(LATENCY_COLORS).map(([key, color]) => (
                  <Line key={key} dataKey={key} name={key.replace("_ms", "")} stroke={color}
                        dot={false} connectNulls={false} isAnimationActive={false} />
                ))}
              </LineChart>
            </ResponsiveContainer>
          </Panel>

          <div className="tr-split">
            <Panel title="Status codes" icon={Hash}>
              {Object.keys(data.status_codes).length === 0 && <Empty text="No requests in this range" />}
              {Object.entries(data.status_codes).map(([code, count]) => (
                <div key={code} className="tr-code">
                  <span className={Number(code) >= 400 ? "tr-code--bad" : undefined}>{code}</span>
                  <span>{count.toLocaleString()}</span>
                </div>
              ))}
            </Panel>
            <Panel title="Routes" icon={Route} subtitle="Grouped by route template" flush>
              {data.routes.length === 0 ? <Empty text="No requests in this range" /> : (
                <div className="kit-table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Route</th>
                        <th className="kit-right">Requests</th>
                        <th className="kit-right">Errors</th>
                        <th className="kit-right">p50</th>
                        <th className="kit-right">p95</th>
                        <th className="kit-right">p99</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.routes.map((r) => (
                        <tr key={`${r.method} ${r.route}`}>
                          <td className="kit-mono">{r.method} {r.route}</td>
                          <td className="kit-right kit-num">{r.requests}</td>
                          <td className="kit-right kit-num">{r.errors}</td>
                          <td className="kit-right kit-num">{fmtMs(r.p50_ms)}</td>
                          <td className="kit-right kit-num">{fmtMs(r.p95_ms)}</td>
                          <td className="kit-right kit-num">{fmtMs(r.p99_ms)}</td>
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
    return <Kpi icon={Users} label="Users" value={totals.users} note="Distinct accounts, pseudonymous" />;
  }
  if (totals.identity === "sessions") {
    return <Kpi icon={Users} label="Sessions" value={totals.sessions} note="The app reports sessions, not accounts" />;
  }
  return <Kpi icon={Users} label="Users" value="—" note="The app sends no enduser.id or session.id" />;
}

function Panel({ title, icon, subtitle, flush = false, children }) {
  return (
    <Card title={title} icon={icon} flush={flush}
          actions={subtitle && <span className="kit-muted ov-chart__note">{subtitle}</span>}>
      <div>{children}</div>
    </Card>
  );
}

function Empty({ text }) {
  return <p className="kit-muted tr-empty">{text}</p>;
}

const tooltipStyle = { background: "#fff", border: "1px solid var(--border)", borderRadius: 8, fontSize: 12 };

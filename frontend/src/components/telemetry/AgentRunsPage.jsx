import { useCallback, useEffect, useRef, useState } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import DashboardLayout from "../DashboardLayout";
import ProjectPicker, { selectStyle } from "./ProjectPicker";
import { getAgentRunSummary, getAgentRuns, getTrace, resolveAgentIncident } from "../../services/api";
import "../overview.css";
import "./agent-runs.css";

const REFRESH_MS = 15000;
const DAY_MINUTES = 1440;
const INK = "#0E1430";
const ERROR_COLOR = "#D64545";
const CATEGORY_COLORS = { agent: INK, llm: "#3B6FD8", tool: "#E08A00", http: "#1F9D55", other: "#8A91A3" };
const LOCAL_PROVIDERS = new Set(["ollama"]);
const WINDOWS = [{ minutes: 60, label: "1 hour" }, { minutes: 1440, label: "24 hours" }, { minutes: 10080, label: "7 days" }];

// Before a project exists the page keeps its full layout, like the Figma dashboard, with every value empty.
const EMPTY_SUMMARY = {
  totals: { runs: 0, failed: 0, failure_rate: null, p50_ms: null, p95_ms: null, model_calls: 0, input_tokens: 0, output_tokens: 0 },
  models: [],
  series: [],
  incidents: [],
};
const NO_PROJECT_HINT = "Create a project above, then send your agent's OpenTelemetry spans to /v1/traces with its key.";

const fmtMs = (v) => (v == null ? "—" : v >= 1000 ? `${(v / 1000).toFixed(2)} s` : `${Math.round(v)} ms`);
const fmtNum = (v) => (v == null ? "Not reported" : v.toLocaleString());
const fmtTokens = (input, output) => (input == null && output == null ? "Not reported" : `${fmtNum(input)} / ${fmtNum(output)}`);
const fmtTime = (iso) => new Date(iso).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });

/** Agent runs (invoke_agent traces): health over time, open incidents, and each run step by step. */
export default function AgentRunsPage() {
  const [project, setProject] = useState(null);
  const [minutes, setMinutes] = useState(DAY_MINUTES);
  const [summary, setSummary] = useState(null);
  const [runs, setRuns] = useState([]);
  const [openTrace, setOpenTrace] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState("");

  const load = useCallback(async () => {
    if (!project) return;
    setRefreshing(true);
    try {
      const params = { minutes, synthetic: "include" };
      const [summaryRes, runsRes] = await Promise.all([getAgentRunSummary(project.id, params), getAgentRuns(project.id, params)]);
      setSummary(summaryRes.data);
      setRuns(runsRes.data);
      setLoadError("");
    } catch (err) {
      // A failed load must not read as "No agent runs in this range".
      setLoadError(err.response?.data?.error || err.message || "Could not load agent runs");
    } finally {
      setRefreshing(false);
    }
  }, [project, minutes]);

  useEffect(() => {
    setOpenTrace(null);
    setSummary(null);
    load();
    const timer = setInterval(load, REFRESH_MS);
    return () => clearInterval(timer);
  }, [load]);

  async function openRun(traceId) {
    try {
      const { data } = await getTrace(project.id, traceId);
      setOpenTrace(data);
    } catch (err) {
      setLoadError(err.response?.data?.error || err.message || "Could not open this run");
    }
  }

  async function resolve(incident) {
    try {
      await resolveAgentIncident(project.id, incident.id);
      await load();
    } catch (err) {
      setLoadError(err.response?.data?.error || err.message || "Could not resolve this incident");
    }
  }

  const incidents = summary?.incidents || [];
  return (
    <DashboardLayout pageTitle="Agent runs" subtitle="Runs, model calls and failures of your AI agents"
                     onRefresh={load} refreshing={refreshing}>
      <ProjectPicker onChange={setProject} />
      {project && (
        <div className="ar-toolbar">
          <select style={selectStyle} value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} aria-label="Time range">
            {WINDOWS.map((w) => <option key={w.minutes} value={w.minutes}>Last {w.label}</option>)}
          </select>
        </div>
      )}

      {project && loadError && (
        <div className="ov-card ov-message" role="alert">
          <p>{summary ? `Showing the last data loaded. ${loadError}` : loadError}</p>
          <button className="btn-ghost" onClick={load}>Try again</button>
        </div>
      )}

      {incidents.length > 0 && <Incidents incidents={incidents} onOpen={openRun} onResolve={resolve} />}

      {project && !summary && !loadError && <div className="ov-card ov-message"><p>Loading agent runs…</p></div>}
      {summary && <Overview summary={summary} minutes={minutes} />}
      {!project && <Overview summary={EMPTY_SUMMARY} minutes={minutes} />}

      {openTrace && <Waterfall trace={openTrace} onClose={() => setOpenTrace(null)} />}

      {summary && <RunsTable runs={runs} total={summary.totals.runs} onOpen={openRun} />}
      {!project && <RunsTable runs={[]} total={0} onOpen={openRun} emptyText={NO_PROJECT_HINT} />}
    </DashboardLayout>
  );
}

function Incidents({ incidents, onOpen, onResolve }) {
  return (
    <section className="ov-card ov-incident ar-incidents" aria-label="Open agent incidents">
      <span className="ov-pill ov-pill--down">{incidents.length === 1 ? "Agent failing" : `${incidents.length} agents failing`}</span>
      {incidents.map((incident) => (
        <div key={incident.id} className="ar-incident">
          <div>
            <h2>{incident.agent}</h2>
            <p>
              {incident.failures} failed run{incident.failures === 1 ? "" : "s"} since {fmtTime(incident.opened_at)}
              {incident.error_type && ` · ${incident.error_type}`}
            </p>
          </div>
          <div className="ar-incident__actions">
            <button className="ov-incident__btn" onClick={() => onOpen(incident.last_trace_id)}>Open last run</button>
            <button className="btn-ghost" onClick={() => onResolve(incident)}>Mark resolved</button>
          </div>
        </div>
      ))}
    </section>
  );
}

function Overview({ summary, minutes }) {
  const { totals, models, series } = summary;
  const hasRuns = totals.runs > 0;
  return (
    <>
      <section className="ov-kpis">
        <Kpi label="Runs" value={totals.runs.toLocaleString()} hint={hasRuns ? `${totals.failed} failed` : "None in this range"} />
        <Kpi label="Failure rate" value={totals.failure_rate == null ? "—" : `${totals.failure_rate}%`}
             hint={hasRuns ? "Runs that ended in error" : "No runs yet"} tone={totals.failed ? "down" : null} />
        <Kpi label="p95 duration" value={fmtMs(totals.p95_ms)} hint={hasRuns ? `Median ${fmtMs(totals.p50_ms)}` : "No runs yet"} />
        <Kpi label="Tokens in / out" value={fmtTokens(totals.input_tokens, totals.output_tokens)}
             hint={`${totals.model_calls.toLocaleString()} model call${totals.model_calls === 1 ? "" : "s"}`} small />
      </section>

      <section className="ov-row">
        <div className="ov-card ov-chart">
          <div className="ov-card__head">
            <h2>Runs over time</h2>
            <span className="ar-legend"><i style={{ background: INK }} />Succeeded <i style={{ background: ERROR_COLOR }} />Failed</span>
          </div>
          <div className="ov-chart__body">
            {!hasRuns ? <p className="ov-empty">The chart fills in after your agent's first run.</p> : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={series.map((b) => ({ ...b, ok: b.runs - b.failed }))} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                  <CartesianGrid stroke="var(--border-subtle)" vertical={false} />
                  <XAxis dataKey="time" stroke="var(--text-muted)" fontSize={12} tickLine={false} axisLine={false}
                         tickFormatter={(t) => bucketLabel(t, minutes)} minTickGap={24} />
                  <YAxis stroke="var(--text-muted)" fontSize={12} tickLine={false} axisLine={false} allowDecimals={false} />
                  <Tooltip labelFormatter={(t) => fmtTime(t)}
                           contentStyle={{ background: "#fff", border: "1px solid var(--border)", borderRadius: 8, fontSize: 13 }} />
                  {/* No entry animation: each refresh redraws the chart and would restart it, leaving the bars empty. */}
                  <Bar dataKey="ok" name="Succeeded" stackId="runs" fill={INK} isAnimationActive={false} />
                  <Bar dataKey="failed" name="Failed" stackId="runs" fill={ERROR_COLOR} isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="ov-card ar-models">
          <div className="ov-card__head"><h2>Models</h2><span>Calls in this range</span></div>
          {models.length === 0 ? <p className="ov-empty">No model calls yet.</p> : (
            <ul>
              {models.map((m) => (
                <li key={m.model}>
                  <div className="ar-models__name">{m.model}</div>
                  <div className="ar-models__meta">
                    {m.calls.toLocaleString()} call{m.calls === 1 ? "" : "s"}
                    {m.failed > 0 && <span className="ar-error"> · {m.failed} failed</span>}
                    {" · "}{fmtTokens(m.input_tokens, m.output_tokens)} tokens
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </>
  );
}

function RunsTable({ runs, total, onOpen, emptyText = "No agent runs in this range." }) {
  return (
    <section className="ov-card ov-table">
      <div className="ar-table-head">
        <h2>Runs</h2>
        <span>{total > runs.length ? `Latest ${runs.length} of ${total.toLocaleString()}` : "Select a run to see each step"}</span>
      </div>
      <div className="ar-scroll">
        <table>
          <thead>
            <tr>
              <th>Status</th><th>Agent</th><th>Started</th><th className="ar-right">Duration</th>
              <th className="ar-right">Model calls</th><th className="ar-right">Tools</th><th className="ar-right">Retries</th>
              <th className="ar-right">Tokens in / out</th><th>Model</th>
            </tr>
          </thead>
          <tbody>
            {runs.length === 0 ? (
              <tr><td colSpan={9} className="ov-empty">{emptyText}</td></tr>
            ) : runs.map((run) => (
              <tr key={run.trace_id} className="ar-row" tabIndex={0} onClick={() => onOpen(run.trace_id)}
                  onKeyDown={(e) => e.key === "Enter" && onOpen(run.trace_id)}>
                <td>
                  <span className={`ov-pill ov-pill--${run.status === "error" ? "down" : "up"}`}>{run.status === "error" ? "Failed" : "Ok"}</span>
                  {run.status === "error" && run.error_type && <div className="ar-sub">{run.error_type}</div>}
                </td>
                <td className="ov-site">{run.agent_id || run.name}</td>
                <td className="ov-num">{fmtTime(run.start_time)}</td>
                <td className="ov-num ar-right">{fmtMs(run.duration_ms)}</td>
                <td className="ov-num ar-right">{run.llm_calls}</td>
                <td className="ov-num ar-right">{run.tool_calls}</td>
                <td className={`ov-num ar-right${run.retries ? " ar-warn" : ""}`}>{run.retries}</td>
                <td className="ov-num ar-right">{fmtTokens(run.input_tokens, run.output_tokens)}</td>
                <td className="ar-sub">{run.models.join(", ") || "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Waterfall({ trace, onClose }) {
  const total = Math.max(trace.duration_ms, 1);
  const llm = trace.spans.filter((s) => s.category === "llm");
  const sum = (key) => (llm.some((s) => s[key] != null) ? llm.reduce((a, s) => a + (s[key] || 0), 0) : null);
  const root = trace.spans.find((s) => s.operation === "invoke_agent") || trace.spans[0];
  const sectionRef = useRef(null);

  // The detail opens under the incidents and KPIs, out of sight; bring it into view when a run is picked.
  useEffect(() => {
    sectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [trace.trace_id]);
  const allLocal = llm.length > 0 && llm.every((s) => LOCAL_PROVIDERS.has(s.provider));
  return (
    <section ref={sectionRef} className="ov-card ar-waterfall" aria-label="Run detail">
      <div className="ov-card__head">
        <h2>Run of {root.agent_id || root.name}</h2>
        <button className="btn-ghost" onClick={onClose}>Close</button>
      </div>
      <p className="ar-waterfall__meta">
        {fmtMs(trace.duration_ms)} · {llm.length} model call{llm.length === 1 ? "" : "s"} · tokens {fmtTokens(sum("input_tokens"), sum("output_tokens"))}
        {allLocal && " · local model, no cost"}
      </p>
      <div className="ar-waterfall__grid">
        {trace.spans.map((span) => <WaterfallRow key={span.span_id} span={span} total={total} />)}
      </div>
    </section>
  );
}

function WaterfallRow({ span, total }) {
  const color = span.status === "error" ? ERROR_COLOR : CATEGORY_COLORS[span.category] || CATEGORY_COLORS.other;
  const left = (span.offset_ms / total) * 100;
  const width = Math.max((span.duration_ms / total) * 100, 0.4);
  const details = [
    span.model,
    span.tool_name && `tool ${span.tool_name}`,
    span.input_tokens != null && `${span.input_tokens}→${span.output_tokens ?? "?"} tok`,
    span.ttft_ms != null && `TTFT ${fmtMs(span.ttft_ms)}`,
    span.attempt > 1 && `attempt ${span.attempt}`,
    span.status === "error" && (span.error_type || "error"),
  ].filter(Boolean).join(" · ");
  return (
    <>
      <div className="ar-step" style={{ paddingLeft: span.depth * 14 }} title={span.name}>
        <span style={{ color }}>●</span>{span.step || span.name}
      </div>
      <div className="ar-track">
        <div style={{ left: `${left}%`, width: `${width}%`, background: color }} />
      </div>
      <div className="ar-detail" title={details}>{fmtMs(span.duration_ms)}{details && ` · ${details}`}</div>
    </>
  );
}

function Kpi({ label, value, hint, tone, small }) {
  return (
    <div className="ov-card ov-kpi">
      <div className="ov-kpi__label">{label}</div>
      <div className={`ov-kpi__value${tone ? ` ov-kpi__value--${tone}` : ""}${small ? " ar-kpi--small" : ""}`}>{value}</div>
      <div className="ov-kpi__hint">{hint}</div>
    </div>
  );
}

function bucketLabel(iso, minutes) {
  const date = new Date(iso);
  return minutes > DAY_MINUTES
    ? date.toLocaleDateString([], { month: "short", day: "numeric" })
    : date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

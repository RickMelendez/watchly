import { useCallback, useEffect, useState } from "react";
import DashboardLayout from "../DashboardLayout";
import ProjectPicker, { selectStyle } from "./ProjectPicker";
import { Empty, Panel } from "./TrafficPage";
import { getAgentRuns, getTrace } from "../../services/api";

const MONO = "JetBrains Mono, monospace";
const REFRESH_MS = 15000;
const CATEGORY_COLORS = { agent: "#a3a3a3", llm: "#0EA5E9", tool: "#F59E0B", http: "#22c55e", other: "#525252" };
const ERROR_COLOR = "#ef4444";
const LOCAL_PROVIDERS = new Set(["ollama"]);
const WINDOWS = [{ minutes: 60, label: "1 hour" }, { minutes: 1440, label: "24 hours" }, { minutes: 10080, label: "7 days" }];

const fmtMs = (v) => (v == null ? "—" : v >= 1000 ? `${(v / 1000).toFixed(2)} s` : `${Math.round(v)} ms`);
const fmtNum = (v) => (v == null ? "Not reported" : v.toLocaleString());

/** Agent runs (invoke_agent traces): model calls with tokens and time to first token, tools, retries. */
export default function AgentRunsPage() {
  const [project, setProject] = useState(null);
  const [minutes, setMinutes] = useState(1440);
  const [runs, setRuns] = useState([]);
  const [openTrace, setOpenTrace] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState("");

  const load = useCallback(async () => {
    if (!project) return;
    setRefreshing(true);
    try {
      const { data } = await getAgentRuns(project.id, { minutes, synthetic: "include" });
      setRuns(data);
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

  return (
    <DashboardLayout pageTitle="Agent runs" onRefresh={load} refreshing={refreshing}>
      <ProjectPicker onChange={setProject} />
      {project && (
        <div style={{ marginBottom: "1rem" }}>
          <select style={selectStyle} value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} aria-label="Time range">
            {WINDOWS.map((w) => <option key={w.minutes} value={w.minutes}>Last {w.label}</option>)}
          </select>
        </div>
      )}

      {openTrace && <Waterfall trace={openTrace} onClose={() => setOpenTrace(null)} />}

      {project && loadError && (
        <Panel title="Agent runs could not be loaded" subtitle={loadError}>
          <button className="btn-ghost" onClick={load} style={{ padding: "0.3rem 0.6rem" }}>Try again</button>
        </Panel>
      )}

      <Panel title="Runs" subtitle="One row per agent run. Open a run to see each step.">
        {runs.length === 0 ? <Empty text={loadError ? "Runs unavailable until the load succeeds" : "No agent runs in this range"} /> : (
          <div style={{ overflowX: "auto" }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Started</th>
                  <th>Agent</th>
                  <th>Status</th>
                  <th style={{ textAlign: "right" }}>Duration</th>
                  <th style={{ textAlign: "right" }}>Model calls</th>
                  <th style={{ textAlign: "right" }}>Tools</th>
                  <th style={{ textAlign: "right" }}>Retries</th>
                  <th style={{ textAlign: "right" }}>Tokens in / out</th>
                  <th>Model</th>
                </tr>
              </thead>
              <tbody>
                {runs.map((run) => (
                  <tr key={run.trace_id} onClick={() => openRun(run.trace_id)} style={{ cursor: "pointer" }}>
                    <td style={{ fontFamily: MONO, fontSize: "0.8rem" }}>{new Date(run.start_time).toLocaleString()}</td>
                    <td>{run.agent_id || run.name}</td>
                    <td style={{ color: run.status === "error" ? ERROR_COLOR : "#22c55e" }}>
                      {run.status === "error" ? `failed${run.error_type ? ` (${run.error_type})` : ""}` : "ok"}
                    </td>
                    <td style={{ textAlign: "right", fontFamily: MONO }}>{fmtMs(run.duration_ms)}</td>
                    <td style={{ textAlign: "right", fontFamily: MONO }}>{run.llm_calls}</td>
                    <td style={{ textAlign: "right", fontFamily: MONO }}>{run.tool_calls}</td>
                    <td style={{ textAlign: "right", fontFamily: MONO, color: run.retries ? "#F59E0B" : "inherit" }}>{run.retries}</td>
                    <td style={{ textAlign: "right", fontFamily: MONO }}>
                      {run.input_tokens == null ? "Not reported" : `${fmtNum(run.input_tokens)} / ${fmtNum(run.output_tokens)}`}
                    </td>
                    <td style={{ fontFamily: MONO, fontSize: "0.8rem" }}>{run.models.join(", ") || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </DashboardLayout>
  );
}

function Waterfall({ trace, onClose }) {
  const total = Math.max(trace.duration_ms, 1);
  const llm = trace.spans.filter((s) => s.category === "llm");
  const sum = (key) => (llm.some((s) => s[key] != null) ? llm.reduce((a, s) => a + (s[key] || 0), 0) : null);
  const root = trace.spans.find((s) => s.operation === "invoke_agent") || trace.spans[0];
  const allLocal = llm.length > 0 && llm.every((s) => LOCAL_PROVIDERS.has(s.provider));
  const cost = allLocal ? "cost: not applicable (local model)" : "cost: not tracked";
  return (
    <Panel title={`Run of ${root.agent_id || root.name}`}
           subtitle={`${fmtMs(trace.duration_ms)} · ${llm.length} model calls · tokens ${fmtNum(sum("input_tokens"))} in / ${fmtNum(sum("output_tokens"))} out · ${cost}`}>
      <button className="btn-ghost" onClick={onClose} style={{ padding: "0.3rem 0.6rem", marginBottom: "0.75rem" }}>Close</button>
      <div style={{ display: "grid", gridTemplateColumns: "minmax(220px, 2fr) 5fr minmax(200px, 2fr)", gap: "0.25rem 0.75rem", alignItems: "center" }}>
        {trace.spans.map((span) => (
          <WaterfallRow key={span.span_id} span={span} total={total} />
        ))}
      </div>
    </Panel>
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
      <div style={{ paddingLeft: span.depth * 14, fontSize: "0.8rem", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}
           title={span.name}>
        <span style={{ color, marginRight: 6 }}>●</span>{span.step || span.name}
      </div>
      <div style={{ position: "relative", height: 14, background: "var(--bg-elevated)" }}>
        <div style={{ position: "absolute", left: `${left}%`, width: `${width}%`, top: 2, bottom: 2, background: color }} />
      </div>
      <div style={{ fontFamily: MONO, fontSize: "0.72rem", color: "var(--text-secondary)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}
           title={details}>
        {fmtMs(span.duration_ms)}{details && ` · ${details}`}
      </div>
    </>
  );
}

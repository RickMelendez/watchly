import { useCallback, useEffect, useRef, useState } from "react";
import { Copy, KeyRound, Plus } from "lucide-react";
import { API_BASE_URL, createProject, getProjects, rotateProjectKey } from "../../services/api";

const SELECTED_KEY = "watchly.project";
const STATE_LABEL = {
  never_received: { text: "No data received yet", color: "#888" },
  receiving: { text: "Receiving data", color: "#22c55e" },
  idle: { text: "No data in the last 5 min", color: "#F59E0B" },
};

function readSelected() {
  try {
    return Number(localStorage.getItem(SELECTED_KEY)) || null;
  } catch {
    return null;
  }
}

/** Picks the project whose telemetry the page shows, and creates projects with a one-time key. */
export default function ProjectPicker({ onChange }) {
  const [projects, setProjects] = useState([]);
  const [selected, setSelected] = useState(readSelected);
  const [newName, setNewName] = useState("");
  const [freshKey, setFreshKey] = useState(null);
  const [error, setError] = useState("");
  const announced = useRef(false);

  const load = useCallback(async () => {
    try {
      const { data } = await getProjects();
      setProjects(data);
      setError("");
      return data;
    } catch (err) {
      setError(err.response?.data?.error || "Could not load projects. Check that the Watchly API is reachable.");
      return [];
    }
  }, []);

  useEffect(() => {
    // Keep trying to pick a project on each refresh, so a page that opened while the API was down recovers.
    const refresh = () => load().then((data) => {
      if (announced.current) return;
      const keep = data.find((p) => p.id === readSelected()) || data[0];
      if (keep) choose(keep);
    });
    refresh();
    const timer = setInterval(refresh, 15000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load]);

  function choose(project) {
    announced.current = true;
    setSelected(project.id);
    try {
      localStorage.setItem(SELECTED_KEY, String(project.id));
    } catch {
      /* private mode: the choice just isn't remembered */
    }
    onChange(project);
  }

  async function handleCreate(event) {
    event.preventDefault();
    setError("");
    try {
      const { data } = await createProject(newName.trim());
      setNewName("");
      setFreshKey({ name: data.name, key: data.ingest_key });
      await load();
      choose(data);
    } catch (err) {
      setError(err.response?.data?.error || "Could not create the project");
    }
  }

  async function handleRotate() {
    setError("");
    try {
      const { data } = await rotateProjectKey(selected);
      setFreshKey({ name: data.name, key: data.ingest_key });
      await load();
    } catch (err) {
      setError(err.response?.data?.error || "Could not create a new key");
    }
  }

  const current = projects.find((p) => p.id === selected);
  const state = current ? STATE_LABEL[current.state] : null;

  return (
    <div className="surface" style={{ padding: "1rem 1.25rem", marginBottom: "1.5rem" }}>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "0.75rem" }}>
        <label style={{ fontSize: "0.75rem", color: "var(--text-muted)" }} htmlFor="project-select">Project</label>
        <select
          id="project-select"
          value={selected || ""}
          onChange={(e) => choose(projects.find((p) => p.id === Number(e.target.value)))}
          style={selectStyle}
          disabled={!projects.length}
        >
          {!projects.length && <option value="">No projects yet</option>}
          {projects.map((p) => (
            <option key={p.id} value={p.id}>{p.name}</option>
          ))}
        </select>
        {state && (
          <span style={{ fontSize: "0.75rem", color: state.color, display: "flex", alignItems: "center", gap: 6 }}>
            <span style={{ width: 7, height: 7, borderRadius: "50%", background: state.color }} />
            {state.text}
          </span>
        )}
        {current && (
          <span style={{ fontSize: "0.7rem", color: "var(--text-muted)", fontFamily: "JetBrains Mono, monospace" }}>
            key {current.key_prefix}…
          </span>
        )}
        {current && (
          <button className="btn-ghost" onClick={handleRotate} style={{ padding: "0.3rem 0.6rem" }}>
            <KeyRound size={13} /> New key
          </button>
        )}
        <form onSubmit={handleCreate} style={{ marginLeft: "auto", display: "flex", gap: "0.5rem" }}>
          <input
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="New project name"
            maxLength={100}
            style={selectStyle}
            aria-label="New project name"
          />
          <button className="btn-ghost" type="submit" disabled={!newName.trim()} style={{ padding: "0.3rem 0.6rem" }}>
            <Plus size={13} /> Create
          </button>
        </form>
      </div>
      {error && <div style={{ color: "#ef4444", fontSize: "0.8rem", marginTop: "0.5rem" }}>{error}</div>}
      {freshKey && <KeyNotice notice={freshKey} onClose={() => setFreshKey(null)} />}
    </div>
  );
}

function KeyNotice({ notice, onClose }) {
  const snippet = [
    `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT=${API_BASE_URL}/v1/traces`,
    // OTLP header values are URL-encoded, so the space after Bearer is %20.
    `OTEL_EXPORTER_OTLP_HEADERS=Authorization=Bearer%20${notice.key}`,
    "OTEL_SERVICE_NAME=<your-service>",
    "OTEL_RESOURCE_ATTRIBUTES=deployment.environment.name=production",
  ].join("\n");
  return (
    <div style={{ marginTop: "1rem", borderTop: "1px solid var(--border)", paddingTop: "1rem" }}>
      <div style={{ fontSize: "0.8125rem", color: "var(--text-primary)", marginBottom: "0.5rem" }}>
        Ingest key for <strong>{notice.name}</strong>. Copy it now: Watchly stores only its hash and cannot show it again.
      </div>
      <pre style={{ margin: 0, padding: "0.75rem", background: "var(--bg-elevated)", fontSize: "0.75rem", overflowX: "auto" }}>
        {snippet}
      </pre>
      <div style={{ display: "flex", gap: "0.5rem", marginTop: "0.5rem" }}>
        <button className="btn-ghost" onClick={() => navigator.clipboard?.writeText(snippet)} style={{ padding: "0.3rem 0.6rem" }}>
          <Copy size={13} /> Copy settings
        </button>
        <button className="btn-ghost" onClick={onClose} style={{ padding: "0.3rem 0.6rem" }}>I saved it</button>
      </div>
    </div>
  );
}

export const selectStyle = {
  background: "var(--bg-elevated)",
  color: "var(--text-primary)",
  border: "1px solid var(--border)",
  borderRadius: 6,
  padding: "0.35rem 0.5rem",
  fontSize: "0.8125rem",
};

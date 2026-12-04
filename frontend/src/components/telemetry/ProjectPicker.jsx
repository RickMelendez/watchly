import { useCallback, useEffect, useRef, useState } from "react";
import { Copy, KeyRound, Plus } from "lucide-react";
import { API_BASE_URL, createProject, getProjects, rotateProjectKey } from "../../services/api";
import { Badge } from "../dashboard/kit";

const SELECTED_KEY = "watchly.project";
const STATE_LABEL = {
  never_received: { text: "No data received yet", tone: "neutral" },
  receiving: { text: "Receiving data", tone: "up" },
  idle: { text: "No data in the last 5 min", tone: "warn" },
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
    <div className="tr-picker">
      <div className="tr-picker__row">
        <label className="kit-muted" htmlFor="project-select">Project</label>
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
          <Badge tone={state.tone}>{state.text}</Badge>
        )}
        {current && (
          <span className="kit-mono kit-muted">
            key {current.key_prefix}…
          </span>
        )}
        {current && (
          <button className="btn btn--secondary btn--sm" onClick={handleRotate}>
            <KeyRound size={13} /> New key
          </button>
        )}
        <form onSubmit={handleCreate} className="tr-picker__create">
          <input
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="New project name"
            maxLength={100}
            style={selectStyle}
            aria-label="New project name"
          />
          <button className="btn btn--secondary btn--sm" type="submit" disabled={!newName.trim()}>
            <Plus size={13} /> Create
          </button>
        </form>
      </div>
      {error && <p className="kit-error tr-picker__error">{error}</p>}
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
    <div className="tr-key">
      <div className="tr-key__text">
        Ingest key for <strong>{notice.name}</strong>. Copy it now: Watchly stores only its hash and cannot show it again.
      </div>
      <pre className="tr-key__snippet">
        {snippet}
      </pre>
      <div className="tr-key__actions">
        <button className="btn btn--secondary btn--sm" onClick={() => navigator.clipboard?.writeText(snippet)}>
          <Copy size={13} /> Copy settings
        </button>
        <button className="btn btn--primary btn--sm" onClick={onClose}>I saved it</button>
      </div>
    </div>
  );
}

export const selectStyle = {
  height: 32,
  padding: "0 10px",
  font: "inherit",
  fontSize: 13,
  color: "var(--ink)",
  background: "#fff",
  border: "1px solid var(--border)",
  borderRadius: 8,
};

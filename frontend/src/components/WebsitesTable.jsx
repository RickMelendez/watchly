import React from "react";
import { ExternalLinkIcon, TrashIcon } from "lucide-react";
import { useToast } from "../hooks/use-toast";

const PILL = { Online: "up", Slow: "slow", Down: "down" };
const LABEL = { Online: "Up" };
const SECONDS_PER_MINUTE = 60;
const SECONDS_PER_HOUR = 3600;

export default function WebsitesTable({ websites, removeWebsite, isFiltered, isLoading }) {
  const { showToast } = useToast();

  const handleRemove = (site) => {
    removeWebsite(site.id);
    if (showToast) showToast({ title: "Removed", description: `${toHost(site.url)} removed from monitoring.` });
  };

  return (
    <table>
      <thead>
        <tr>
          <th>Status</th><th>Monitor</th><th>Uptime</th><th>Response</th><th>Check every</th>
          <th><span className="sr-only">Actions</span></th>
        </tr>
      </thead>
      <tbody>
        {websites.length === 0 ? (
          <tr>
            <td colSpan={6} className="ov-empty">
              {emptyText(isLoading, isFiltered)}
            </td>
          </tr>
        ) : websites.map((site) => (
          <tr key={site.id}>
            <td><span className={`ov-pill ov-pill--${PILL[site.status] || "pending"}`}>{LABEL[site.status] || site.status}</span></td>
            <td className="ov-site" title={site.url}>{toHost(site.url)}</td>
            <td className="ov-num">{Number.isFinite(site.numericUptime) ? `${(site.numericUptime * 100).toFixed(1)}%` : "—"}</td>
            <td className="ov-num">{site.numericResponseTime > 0 ? formatMs(site.numericResponseTime) : "—"}</td>
            <td className="ov-num">{formatFrequency(site.frequency)}</td>
            <td>
              <div className="ws-actions">
                <a className="ws-icon" href={site.url} target="_blank" rel="noopener noreferrer"
                   aria-label={`Open ${toHost(site.url)}`} title="Open website">
                  <ExternalLinkIcon size={15} />
                </a>
                <button className="ws-icon ws-icon--danger" type="button" onClick={() => handleRemove(site)}
                        aria-label={`Remove ${toHost(site.url)}`} title="Remove">
                  <TrashIcon size={15} />
                </button>
              </div>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function emptyText(isLoading, isFiltered) {
  if (isLoading) return "Loading your monitors…";
  return isFiltered ? "No monitors match your search." : "No monitors yet. Add your first one above.";
}

// The address without its scheme or trailing slash: the host, plus the path when there is one.
function toHost(url) {
  try {
    const { host, pathname, search } = new URL(url);
    return `${host}${pathname === "/" ? "" : pathname}${search}`;
  } catch {
    return url;
  }
}

function formatMs(ms) {
  return ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.round(ms)} ms`;
}

function formatFrequency(seconds = SECONDS_PER_MINUTE) {
  if (seconds >= SECONDS_PER_HOUR) return `${seconds / SECONDS_PER_HOUR} h`;
  if (seconds >= SECONDS_PER_MINUTE) return `${seconds / SECONDS_PER_MINUTE} min`;
  return `${seconds} s`;
}

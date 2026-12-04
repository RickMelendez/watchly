import React from "react";
import { ExternalLinkIcon, TrashIcon } from "lucide-react";
import { useToast } from "../hooks/use-toast";
import { Badge } from "./dashboard/kit";

const TONE = { Online: "up", Slow: "warn", Down: "down" };
const LABEL = { Online: "Up" };
const SECONDS_PER_MINUTE = 60;
const SECONDS_PER_HOUR = 3600;

export default function WebsitesTable({ websites, removeWebsite, isFiltered, isLoading }) {
  const { showToast } = useToast();

  const handleRemove = async (site) => {
    const isRemoved = await removeWebsite(site.id);
    if (isRemoved && showToast) showToast({ title: "Deleted", description: `${toHost(site.url)} is no longer monitored.` });
  };

  return (
    <table>
      <thead>
        <tr>
          <th>Status</th><th>Monitor</th><th>Uptime</th><th>Response</th><th>Check every</th>
          <th className="kit-right"><span className="sr-only">Actions</span></th>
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
            <td><Badge tone={TONE[site.status] || "neutral"}>{LABEL[site.status] || site.status}</Badge></td>
            <td title={site.url}>
              <span className="kit-strong">{toHost(site.url)}</span>
              <span className="kit-sub">{site.url}</span>
            </td>
            <td className="kit-num">{Number.isFinite(site.numericUptime) ? `${(site.numericUptime * 100).toFixed(1)}%` : "—"}</td>
            <td className="kit-num">{site.numericResponseTime > 0 ? formatMs(site.numericResponseTime) : "—"}</td>
            <td className="kit-num">{formatFrequency(site.frequency)}</td>
            <td>
              <div className="ws-actions">
                <a className="btn btn--ghost btn--icon btn--sm" href={site.url} target="_blank" rel="noopener noreferrer"
                   aria-label={`Open ${toHost(site.url)}`} title="Open website">
                  <ExternalLinkIcon size={15} />
                </a>
                <button className="btn btn--danger btn--sm" type="button" onClick={() => handleRemove(site)}
                        aria-label={`Delete ${toHost(site.url)}`}>
                  <TrashIcon size={14} />
                  Delete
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

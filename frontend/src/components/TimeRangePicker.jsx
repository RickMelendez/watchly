import React, { useEffect, useRef, useState } from "react";
import { CalendarClock, ChevronDown } from "lucide-react";

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

const PRESETS = [
    { id: "5m", label: "5 min", ms: 5 * MINUTE_MS },
    { id: "10m", label: "10 min", ms: 10 * MINUTE_MS },
    { id: "30m", label: "30 min", ms: 30 * MINUTE_MS },
    { id: "1h", label: "1 hour", ms: HOUR_MS },
    { id: "2h", label: "2 hours", ms: 2 * HOUR_MS },
    { id: "3h", label: "3 hours", ms: 3 * HOUR_MS },
    { id: "4h", label: "4 hours", ms: 4 * HOUR_MS },
    { id: "12h", label: "12 hours", ms: 12 * HOUR_MS },
    { id: "1d", label: "1 day", ms: DAY_MS },
    { id: "3d", label: "3 days", ms: 3 * DAY_MS },
    { id: "7d", label: "1 week", ms: 7 * DAY_MS },
    { id: "30d", label: "30 days", ms: 30 * DAY_MS },
];

export const ALL_TIME = { preset: "all" };

// Turns the picked range into ISO times for the API. Relative ranges are measured from the
// moment of the call, so a refresh moves the window forward.
export function toTimeBounds(range, now = Date.now()) {
    if (range.preset === "custom") {
        return { since: new Date(range.start).toISOString(), until: new Date(range.end).toISOString() };
    }
    const preset = PRESETS.find((p) => p.id === range.preset);
    return preset ? { since: new Date(now - preset.ms).toISOString() } : {};
}

function describe(range) {
    if (range.preset === "custom") return `${formatLocal(range.start)} → ${formatLocal(range.end)}`;
    const preset = PRESETS.find((p) => p.id === range.preset);
    return preset ? `Last ${preset.label}` : "All time";
}

function formatLocal(value) {
    return new Date(value).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

// datetime-local inputs want "YYYY-MM-DDTHH:mm" in local time.
function toInputValue(ms) {
    const date = new Date(ms - new Date(ms).getTimezoneOffset() * MINUTE_MS);
    return date.toISOString().slice(0, 16);
}

export default function TimeRangePicker({ value, onChange }) {
    const [isOpen, setIsOpen] = useState(false);
    const [start, setStart] = useState(() => toInputValue(Date.now() - HOUR_MS));
    const [end, setEnd] = useState(() => toInputValue(Date.now()));
    const rootRef = useRef(null);

    useEffect(() => {
        if (!isOpen) return undefined;
        const handleClick = (e) => { if (!rootRef.current?.contains(e.target)) setIsOpen(false); };
        const handleKey = (e) => { if (e.key === "Escape") setIsOpen(false); };
        document.addEventListener("mousedown", handleClick);
        document.addEventListener("keydown", handleKey);
        return () => {
            document.removeEventListener("mousedown", handleClick);
            document.removeEventListener("keydown", handleKey);
        };
    }, [isOpen]);

    const pick = (range) => {
        onChange(range);
        setIsOpen(false);
    };

    const isCustomValid = start && end && new Date(start) < new Date(end);

    return (
        <div className="trp" ref={rootRef}>
            <button type="button" className="btn btn--secondary" onClick={() => setIsOpen((v) => !v)}
                    aria-haspopup="dialog" aria-expanded={isOpen}>
                <CalendarClock size={14} aria-hidden="true" />
                {describe(value)}
                <ChevronDown size={14} aria-hidden="true" />
            </button>
            {isOpen && (
                <div className="trp__panel" role="dialog" aria-label="Time range">
                    <div className="trp__label">Relative</div>
                    <div className="trp__presets">
                        {PRESETS.map((p) => (
                            <button key={p.id} type="button" onClick={() => pick({ preset: p.id })}
                                    className={`trp__preset${value.preset === p.id ? " is-active" : ""}`}>
                                {p.label}
                            </button>
                        ))}
                        <button type="button" onClick={() => pick(ALL_TIME)}
                                className={`trp__preset${value.preset === "all" ? " is-active" : ""}`}>
                            All time
                        </button>
                    </div>
                    <div className="trp__label">Custom range</div>
                    <div className="trp__custom">
                        <label>From<input type="datetime-local" className="input" value={start}
                                          onChange={(e) => setStart(e.target.value)} /></label>
                        <label>To<input type="datetime-local" className="input" value={end}
                                        onChange={(e) => setEnd(e.target.value)} /></label>
                    </div>
                    {!isCustomValid && <p className="kit-error trp__error">From must be before To.</p>}
                    <button type="button" className="btn btn--primary btn--sm trp__apply" disabled={!isCustomValid}
                            onClick={() => pick({ preset: "custom", start, end })}>
                        Apply range
                    </button>
                </div>
            )}
        </div>
    );
}

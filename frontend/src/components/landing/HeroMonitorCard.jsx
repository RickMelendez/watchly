import { useEffect, useState } from "react";

const CHECK_SECONDS = 30;
const BARS = 24;

// Sample workspace shown on the home page; every number in it is illustrative.
const MONITORS = [
  { host: "yoursite.com", status: "up", label: "Up", responseMs: 142, barBase: 7 },
  { host: "api.yoursite.com", status: "up", label: "Up", responseMs: 88, barBase: 5 },
  { host: "checkout.yoursite.com", status: "slow", label: "Slow", responseMs: 1200, barBase: 9 },
  { host: "status.yoursite.com", status: "up", label: "Up", responseMs: 61, barBase: 4 },
];

const formatResponse = (ms) => (ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${ms} ms`);

const barHeight = (monitor, index, tick) => {
  const jitter = (index * 7 + tick * 3 + monitor.barBase) % 5;
  const climb = monitor.status === "slow" ? Math.max(0, index - 12) * 0.9 : 0;
  return monitor.barBase + jitter + climb;
};

export default function HeroMonitorCard() {
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return undefined;
    const timer = setInterval(() => setTick((value) => value + 1), 1000);
    return () => clearInterval(timer);
  }, []);

  const secondsLeft = CHECK_SECONDS - (tick % CHECK_SECONDS);
  const checksDone = Math.floor(tick / CHECK_SECONDS);

  return (
    <div className="monitor-card" aria-label="Example monitors">
      <div className="monitor-card__head">
        <strong>4 monitors</strong>
        <span aria-live="off">Next check in {secondsLeft} s</span>
      </div>
      {MONITORS.map((monitor) => (
        <div className="monitor-card__row" key={monitor.host}>
          <span className={`status status--${monitor.status}`}>{monitor.label}</span>
          <span className="monitor-card__host">{monitor.host}</span>
          <span className="monitor-card__spark" aria-hidden="true">
            {Array.from({ length: BARS }, (_, index) => (
              <i
                key={index}
                className={monitor.status === "slow" && index > 12 ? "is-slow" : undefined}
                style={{ height: barHeight(monitor, index + checksDone, tick) }}
              />
            ))}
          </span>
          <span className="monitor-card__ms">{formatResponse(monitor.responseMs)}</span>
        </div>
      ))}
      <p className="monitor-card__note">
        checkout.yoursite.com slowed down at 14:02. You get an alert if it stops answering.
      </p>
    </div>
  );
}

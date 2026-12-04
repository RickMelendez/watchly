import React from "react";
import { ArrowDownRight, ArrowUpRight } from "lucide-react";

// Shared pieces of the "Dashboard kit v2" Figma frame, so every page draws cards, KPIs and badges the same way.

export function Card({ title, icon: Icon, meta, actions, flush = false, className = "", children }) {
  return (
    <section className={`kit-card${flush ? " kit-card--flush" : ""} ${className}`.trim()}>
      {(title || actions) && (
        <header className="kit-card__head">
          <div className="kit-card__title">
            {Icon && <Icon size={14} aria-hidden="true" />}
            <h2>{title}</h2>
            {meta !== undefined && <span className="kit-card__meta">{meta}</span>}
          </div>
          {actions && <div className="kit-card__actions">{actions}</div>}
        </header>
      )}
      {children}
    </section>
  );
}

// tone colours the value; delta is { direction: "up" | "down", text, isGood }.
export function Kpi({ icon: Icon, label, value, tone, delta, note }) {
  return (
    <div className="kit-kpi">
      <div className="kit-kpi__head">
        {Icon && <Icon size={14} aria-hidden="true" />}
        <span>{label}</span>
      </div>
      <div className={`kit-kpi__value${tone ? ` kit-kpi__value--${tone}` : ""}`}>{value}</div>
      {(delta || note) && (
        <div className="kit-kpi__foot">
          {delta && (
            <span className={`kit-delta kit-delta--${delta.isGood ? "good" : "bad"}`}>
              {delta.direction === "down" ? <ArrowDownRight size={12} /> : <ArrowUpRight size={12} />}
              {delta.text}
            </span>
          )}
          {note && <span className="kit-kpi__note">{note}</span>}
        </div>
      )}
    </div>
  );
}

export function KpiRow({ children }) {
  return <div className="kit-kpis">{children}</div>;
}

// tone: up | down | warn | info | neutral
export function Badge({ tone = "neutral", children }) {
  return <span className={`kit-badge kit-badge--${tone}`}>{children}</span>;
}

export function Segmented({ options, value, onChange, label }) {
  return (
    <div className="kit-segmented" role="group" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          className={option.value === value ? "is-active" : ""}
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
        >
          {option.label}
          {option.count > 0 && <span className="kit-segmented__count">{option.count}</span>}
        </button>
      ))}
    </div>
  );
}

export function EmptyState({ icon: Icon, title, text, children }) {
  return (
    <div className="kit-empty">
      {Icon && <span className="kit-empty__icon"><Icon size={18} aria-hidden="true" /></span>}
      <p className="kit-empty__title">{title}</p>
      {text && <p className="kit-empty__text">{text}</p>}
      {children}
    </div>
  );
}

export function Loading({ text = "Loading…" }) {
  return <div className="kit-loading" role="status">{text}</div>;
}

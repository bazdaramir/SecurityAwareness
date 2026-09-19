import type { ReactNode } from "react";
import { ApiError } from "../api/client";

export function PageHeader({ eyebrow, title, description, actions }: { eyebrow?: string; title: string; description?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="page-header">
      <div>
        {eyebrow && <div className="eyebrow">{eyebrow}</div>}
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {actions && <div className="row">{actions}</div>}
    </header>
  );
}

export function Card({ title, subtitle, actions, children, className = "" }: { title?: ReactNode; subtitle?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`card ${className}`}>
      {(title || actions) && (
        <div className="card-header">
          <div>
            {title && <h2>{title}</h2>}
            {subtitle && <p>{subtitle}</p>}
          </div>
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

export function Loading({ label = "Loading…" }: { label?: string }) {
  return (
    <div className="loading" role="status">
      <span className="spinner" aria-hidden /> {label}
    </div>
  );
}

export function ErrorNotice({ error }: { error: unknown }) {
  const message = error instanceof ApiError ? error.message : "Something went wrong. Please try again.";
  const details = error instanceof ApiError && Array.isArray(error.details) ? (error.details as Array<{ path?: string; message: string }>) : [];
  return (
    <div className="callout critical" role="alert">
      <strong>{message}</strong>
      {details.length > 0 && (
        <ul className="small" style={{ margin: "6px 0 0", paddingLeft: 18 }}>
          {details.slice(0, 8).map((d, i) => (
            <li key={i}>
              {d.path ? <code>{d.path}</code> : null} {d.message}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>;
}

export function Stat({ label, value, delta, hint }: { label: string; value: ReactNode; delta?: ReactNode; hint?: ReactNode }) {
  return (
    <div className="stat">
      <span className="label">{label}</span>
      <span className="value">{value}</span>
      {delta && <span className="delta">{delta}</span>}
      {hint && <span className="xsmall muted">{hint}</span>}
    </div>
  );
}

export function Suppressed({ reason }: { reason: string }) {
  return (
    <div className="suppressed">
      <ShieldIcon /> {reason}
    </div>
  );
}

// ---------- level, trend, classification ----------

export type Level = "insufficient_evidence" | "emerging" | "developing" | "proficient" | "strong";

const LEVELS: Record<Level, { label: string; steps: number }> = {
  insufficient_evidence: { label: "Not enough evidence yet", steps: 0 },
  emerging: { label: "Emerging", steps: 1 },
  developing: { label: "Developing", steps: 2 },
  proficient: { label: "Proficient", steps: 3 },
  strong: { label: "Strong", steps: 4 },
};

/** A skill level is shown as a 4-step ordinal meter plus its label — never as a bare number. */
export function LevelMeter({ level, compact = false }: { level: Level; compact?: boolean }) {
  const info = LEVELS[level];
  return (
    <span className="row" style={{ gap: 8, flexWrap: "nowrap" }} title={info.label}>
      <span aria-hidden style={{ display: "inline-flex", gap: 2 }}>
        {[1, 2, 3, 4].map((step) => (
          <span
            key={step}
            style={{
              width: compact ? 10 : 14,
              height: 8,
              borderRadius: 2,
              background: step <= info.steps ? `var(--level-${info.steps})` : "var(--surface-sunken)",
            }}
          />
        ))}
      </span>
      <span className={compact ? "xsmall secondary" : "small"} style={{ whiteSpace: "nowrap" }}>
        {info.label}
      </span>
    </span>
  );
}

export function TrendBadge({ trend }: { trend: string }) {
  if (trend === "improving") return <span className="badge good">↑ Improving</span>;
  if (trend === "declining") return <span className="badge warning">↓ Needs attention</span>;
  if (trend === "stable") return <span className="badge">→ Stable</span>;
  return <span className="xsmall muted">Too early to tell</span>;
}

export function ClassificationBadge({ classification }: { classification: string }) {
  if (classification === "safe") return <span className="badge good">✓ Safe choice</span>;
  if (classification === "partially_safe") return <span className="badge warning">◐ Partly safe</span>;
  if (classification === "unsafe") return <span className="badge critical">✕ Risky choice</span>;
  return <span className="badge">Neutral</span>;
}

export function OutcomeBadge({ outcome }: { outcome: string | null }) {
  if (outcome === "secure_handling") return <span className="badge good">✓ Handled safely</span>;
  if (outcome === "partially_safe") return <span className="badge warning">◐ Partly safe</span>;
  if (outcome === "unsafe_action") return <span className="badge critical">✕ Risky action taken</span>;
  return <span className="badge">—</span>;
}

export function ChallengeDots({ level }: { level: number }) {
  return (
    <span className="row xsmall muted" style={{ gap: 6, flexWrap: "nowrap" }} title={`Challenge ${level} of 5`}>
      <span aria-hidden style={{ display: "inline-flex", gap: 2 }}>
        {[1, 2, 3, 4, 5].map((i) => (
          <span key={i} style={{ width: 6, height: 6, borderRadius: "50%", background: i <= level ? "var(--ink-2)" : "var(--surface-sunken)" }} />
        ))}
      </span>
      Challenge {level}/5
    </span>
  );
}

export function ShieldIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M12 3l8 3v6c0 5-3.4 8.6-8 10-4.6-1.4-8-5-8-10V6z" />
    </svg>
  );
}

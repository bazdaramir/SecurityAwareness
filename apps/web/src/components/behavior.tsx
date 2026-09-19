import type { ReactNode } from "react";
import { pct } from "../lib/format";

export interface Evidence {
  status: "observed" | "inferred" | "unknown";
  label: string;
  observations: number;
  interval: [number, number] | null;
  consistency: number | null;
  daysSinceLast: number | null;
  limitations: string[];
}

const EVIDENCE_HELP: Record<Evidence["status"], string> = {
  observed: "Seen repeatedly and recently, consistently enough to rely on.",
  inferred: "Suggested by limited, older or mixed evidence — treat as a hint.",
  unknown: "No decisions yet.",
};

export function EvidenceBadge({ evidence }: { evidence: Evidence }) {
  const detail = [EVIDENCE_HELP[evidence.status], ...evidence.limitations].join(" ");
  const className = evidence.status === "observed" ? "badge accent" : evidence.status === "inferred" ? "badge" : "chip";
  return (
    <span className={`evidence-badge ${className}`} title={detail}>
      <span className={`evidence-dot ${evidence.status}`} aria-hidden />
      {evidence.label}
      <span className="sr-only">: {detail}</span>
    </span>
  );
}

/** The likely range of the safe-decision rate: wide means uncertain. */
export function IntervalBar({ interval, label }: { interval: [number, number] | null; label: string }) {
  if (!interval) return <span className="xsmall muted">No range yet</span>;
  const [lo, hi] = interval;
  return (
    <span className="interval" role="img" aria-label={`${label}: likely between ${pct(lo)} and ${pct(hi)} safe`}>
      <span className="interval-track">
        <span className="interval-range" style={{ left: `${lo * 100}%`, width: `${Math.max(2, (hi - lo) * 100)}%` }} />
      </span>
      <span className="xsmall secondary">
        {pct(lo)}–{pct(hi)}
      </span>
    </span>
  );
}

export interface ChainStep {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  tone?: "neutral" | "good" | "warning";
}

export function Chain({ steps, label }: { steps: ChainStep[]; label: string }) {
  return (
    <ol className="chain" aria-label={label}>
      {steps.map((step) => (
        <li key={step.label} className={`chain-step ${step.tone ?? "neutral"}`}>
          <span className="chain-label">{step.label}</span>
          <span className="chain-value">{step.value}</span>
          {step.hint && <span className="xsmall muted">{step.hint}</span>}
        </li>
      ))}
    </ol>
  );
}

export function SignedGap({ gap }: { gap: number | null }) {
  if (gap === null) return <span className="muted">—</span>;
  const points = Math.round(gap * 100);
  if (points === 0) return <span className="secondary">±0 pts</span>;
  return <span className={points > 0 ? "gap-worse" : "gap-better"}>{points > 0 ? `+${points}` : points} pts</span>;
}

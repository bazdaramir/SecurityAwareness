import type { ReactNode } from "react";
import { LevelDistribution, LineChart, monthLabels } from "../../components/charts";
import { Card, Suppressed } from "../../components/ui";
import { date, pct, relativeDays } from "../../lib/format";
import type { Change, ReportMeta, SkillDist, Theme, TrendPoint } from "./reportTypes";

export const PERIODS = [
  { id: "30", label: "Last 30 days" },
  { id: "90", label: "Last 90 days" },
  { id: "180", label: "Last 6 months" },
  { id: "365", label: "Last 12 months" },
];

export function periodQuery(days: string): { from: string } {
  const from = new Date(Date.now() - Number(days) * 86_400_000);
  return { from: from.toISOString().slice(0, 10) };
}

export function MetaLine({ meta }: { meta: ReportMeta }) {
  return (
    <p className="xsmall muted">
      {date(meta.period.from)} – {date(meta.period.to)} · Groups smaller than {meta.privacy.minGroupSize} learners are hidden. {meta.notes.join(" ")}
    </p>
  );
}

export function Delta({ current, previous, higherIsBetter }: { current: number | null; previous: number | null | undefined; higherIsBetter: boolean }) {
  if (current === null || previous === null || previous === undefined) return <span className="muted">No comparison period</span>;
  const diff = current - previous;
  if (Math.abs(diff) < 0.005) return <span className="muted">No change vs previous period</span>;
  const good = higherIsBetter ? diff > 0 : diff < 0;
  return (
    <span className={good ? "delta up-good" : "delta down-bad"}>
      {diff > 0 ? "▲" : "▼"} {Math.abs(diff * 100).toFixed(1)} pts vs previous period
    </span>
  );
}

export function RateTile({ label, value, previous, higherIsBetter, hint }: { label: string; value: number | null; previous?: number | null; higherIsBetter: boolean; hint?: ReactNode }) {
  return (
    <div className="card stat">
      <span className="label">{label}</span>
      <span className="value">{pct(value)}</span>
      {previous !== undefined && <Delta current={value} previous={previous} higherIsBetter={higherIsBetter} />}
      {hint && <span className="xsmall muted">{hint}</span>}
    </div>
  );
}

export function BehaviorTrend({ trend, title = "Behavior over time" }: { trend: TrendPoint[]; title?: string }) {
  const visible = trend.filter((t): t is Extract<TrendPoint, { suppressed: false }> => !t.suppressed);
  const hidden = trend.length - visible.length;
  return (
    <Card title={title} subtitle="Monthly, simulated decisions. Months with too few learners are hidden.">
      {visible.length === 0 ? (
        <Suppressed reason="Not enough learners in any month of this period to show a trend." />
      ) : (
        <LineChart
          caption="Monthly safe decision rate, risky link or attachment rate, and report rate"
          labels={monthLabels(visible.map((t) => t.month))}
          series={[
            { id: "safe", label: "Safe decisions", color: "var(--series-1)", values: visible.map((t) => t.safeDecisionRate) },
            { id: "report", label: "Reported when possible", color: "var(--series-3)", values: visible.map((t) => t.reportRate) },
            { id: "click", label: "Clicked risky link/attachment", color: "var(--series-2)", values: visible.map((t) => t.clickRate) },
          ]}
        />
      )}
      {hidden > 0 && <p className="xsmall muted">{hidden} month(s) hidden for privacy.</p>}
    </Card>
  );
}

export function ThemesCard({ themes, title = "Human-risk themes" }: { themes: Theme[]; title?: string }) {
  const visible = themes.filter((t): t is Extract<Theme, { suppressed: false }> => !t.suppressed).sort((a, b) => (b.unsafeRate ?? 0) - (a.unsafeRate ?? 0));
  return (
    <Card title={title} subtitle="Share of decisions that were risky when each pressure cue was present. Scenario-performance patterns, not diagnoses.">
      {visible.length === 0 ? (
        <Suppressed reason="Not enough learners to show themes." />
      ) : (
        <div className="stack tight">
          {visible.slice(0, 8).map((t) => (
            <div key={t.cue} className="stack tight" style={{ gap: 3 }}>
              <div className="row between small">
                <span>{t.name}</span>
                <span className="tabular secondary">
                  {pct(t.unsafeRate)} <span className="xsmall muted">of {t.decisions} decisions</span>
                </span>
              </div>
              <div style={{ height: 10, background: "var(--surface-sunken)", borderRadius: 4 }}>
                <div style={{ width: `${(t.unsafeRate ?? 0) * 100}%`, height: "100%", background: "var(--series-1)", borderRadius: 4 }} />
              </div>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

export function SkillDistributionCard({ skills, freshness, title = "Skill levels across learners" }: { skills: SkillDist[]; freshness?: { oldestComputedAt: string | null }; title?: string }) {
  const visible = skills.filter((s): s is Extract<SkillDist, { suppressed: false }> => !s.suppressed);
  return (
    <Card title={title} subtitle="Current evidenced levels (learners without enough evidence are excluded).">
      {visible.length === 0 ? (
        <Suppressed reason="Not enough assessed learners to show skill levels." />
      ) : (
        <LevelDistribution rows={visible.map((s) => ({ id: s.skillId, label: s.name, levels: s.levels }))} />
      )}
      {skills.length > visible.length && <p className="xsmall muted" style={{ marginTop: 8 }}>{skills.length - visible.length} skill(s) hidden for privacy.</p>}
      {freshness?.oldestComputedAt && (
        <p className="xsmall muted" style={{ marginTop: 4 }}>
          Levels last recomputed {relativeDays(freshness.oldestComputedAt)}. Levels decay with time, so they are refreshed on a schedule.
        </p>
      )}
    </Card>
  );
}

export function ChangeCard({ change }: { change: Change }) {
  return (
    <Card title="Improvement over time" subtitle="First evidenced level vs latest level, per learner and skill (up to the end of the period).">
      {change.suppressed ? (
        <Suppressed reason={change.reason} />
      ) : (
        <div className="stack">
          <div className="grid three">
            <div className="stat">
              <span className="label">Improved</span>
              <span className="value">{pct(change.improvedShare)}</span>
            </div>
            <div className="stat">
              <span className="label">Unchanged</span>
              <span className="value">{pct(change.unchangedShare)}</span>
            </div>
            <div className="stat">
              <span className="label">Declined</span>
              <span className="value">{pct(change.declinedShare)}</span>
            </div>
          </div>
          <p className="small secondary">
            Based on {change.learnerSkillPairs} learner-skill histories from {change.learners} learners.{" "}
            {change.retention.checks > 0
              ? `Retention: ${pct(change.retention.retainedShare)} of proficient skills stayed proficient when reassessed after 90+ days (${change.retention.checks} checks).`
              : "Retention checks (reassessment after 90+ days) will appear as history builds."}
          </p>
          <p className="xsmall muted">Improvement indicates change in simulated behavior. It does not by itself prove reduced organizational risk.</p>
        </div>
      )}
    </Card>
  );
}

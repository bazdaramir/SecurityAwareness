import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { get } from "../../api/client";
import { Chain, SignedGap } from "../../components/behavior";
import { Card, ChallengeDots, ErrorNotice, Loading, PageHeader, Suppressed } from "../../components/ui";
import { pct } from "../../lib/format";
import type { ReportMeta, Suppressible } from "./reportTypes";
import { MetaLine, PERIODS, periodQuery } from "./shared";

interface PathSummary {
  sessions: number;
  signal: { opportunities: number; inspectedRate: number | null };
  verification: { independentRate: number | null; inBandRate: number | null };
  firstDecision: { safeRate: number | null; partiallySafeRate: number | null; unsafeRate: number | null };
  consequence: { secureRate: number | null; containedRate: number | null; compromisedRate: number | null };
  knowingDoingGap: { sessionsWithUnsafeDecision: number; rate: number | null };
}

interface RecoverySummary {
  mistakes: number;
  opportunities: number;
  withoutOpportunity: number;
  detectedRate: number | null;
  stoppedRate: number | null;
  reportedRate: number | null;
  concealedRate: number | null;
  containedRate: number | null;
}

type ContextRow = { id: string; name: string } & Suppressible<{ learners: number; decisions: number; unsafeRate: number | null; withoutUnsafeRate: number | null; gap: number | null }>;

interface InterventionGroup {
  suppressed: boolean;
  learners: number | null;
  beforeSafeRate?: number | null;
  afterSafeRate?: number | null;
  change?: number | null;
  retention?: { learners: number | null; safeRate: number | null };
}

interface InterventionRow {
  moduleId: string;
  title: string;
  skills: Array<{ id: string; name: string }>;
  completed: InterventionGroup;
  notCompleted: InterventionGroup;
  differenceInChange: number | null;
  assessment: "insufficient_data" | "appears_helpful" | "no_observable_difference" | "appears_worse";
  minimumSample: number;
}

type BehaviorReport = ReportMeta & { contexts: ContextRow[]; interventions: InterventionRow[]; interventionCaveats: string[] } & (
    | { suppressed: true; reason: string }
    | { suppressed: false; learners: number; path: PathSummary; recovery: RecoverySummary }
  );

const ASSESSMENT: Record<InterventionRow["assessment"], { label: string; badge: string }> = {
  appears_helpful: { label: "Appears helpful", badge: "good" },
  no_observable_difference: { label: "No observable difference", badge: "" },
  appears_worse: { label: "Review — comparison group did better", badge: "warning" },
  insufficient_data: { label: "Not enough data", badge: "" },
};

function PeriodSelect({ period, setPeriod }: { period: string; setPeriod: (value: string) => void }) {
  return (
    <select className="input" value={period} onChange={(e) => setPeriod(e.target.value)} aria-label="Period">
      {PERIODS.map((p) => (
        <option key={p.id} value={p.id}>
          {p.label}
        </option>
      ))}
    </select>
  );
}

const signedPoints = (value: number | null | undefined) => (value === null || value === undefined ? "—" : `${value > 0 ? "+" : ""}${Math.round(value * 100)} pts`);

export function BehaviorIntelligencePage() {
  const [period, setPeriod] = useState("365");
  const report = useQuery({ queryKey: ["behavior-report", period], queryFn: () => get<BehaviorReport>("/reports/behavior", periodQuery(period)) });
  if (report.isLoading) return <Loading />;
  if (report.error) return <ErrorNotice error={report.error} />;
  const r = report.data!;
  const contexts = [...r.contexts].sort((a, b) => (b.suppressed ? -1 : (b.gap ?? -1)) - (a.suppressed ? -1 : (a.gap ?? -1)));

  return (
    <>
      <PageHeader
        eyebrow="Program"
        title="Behavior intelligence"
        description="What people actually do across the whole path of a decision — spotting the signal, verifying, deciding, and recovering after a mistake — and which pressures make that harder."
        actions={<PeriodSelect period={period} setPeriod={setPeriod} />}
      />
      <MetaLine meta={r} />
      {r.suppressed ? (
        <Card>
          <Suppressed reason={r.reason} />
        </Card>
      ) : (
        <>
          <Card title="Decision path" subtitle={`Signal → Verification → Decision → Consequence → Recovery, across ${r.path.sessions} completed scenarios.`}>
            <Chain
              label="Decision path stages"
              steps={[
                { label: "Checked a warning sign first", value: pct(r.path.signal.inspectedRate), hint: `of ${r.path.signal.opportunities} scenarios with one to check` },
                { label: "Verified independently", value: pct(r.path.verification.independentRate), hint: `${pct(r.path.verification.inBandRate)} asked the message itself` },
                { label: "Safe first decision", value: pct(r.path.firstDecision.safeRate), hint: `${pct(r.path.firstDecision.unsafeRate)} risky` },
                { label: "Ended secure or contained", value: pct(sum(r.path.consequence.secureRate, r.path.consequence.containedRate)), hint: `${pct(r.path.consequence.compromisedRate)} compromised` },
                { label: "Reported after a mistake", value: pct(r.recovery.reportedRate), hint: `of ${r.recovery.opportunities} chances` },
              ]}
            />
            {r.path.knowingDoingGap.rate !== null && (
              <p className="small" style={{ marginBottom: 0 }}>
                <strong>{pct(r.path.knowingDoingGap.rate)}</strong> of scenarios with a risky decision had that decision made <em>after</em> a warning sign was inspected. Where this is
                high, more knowledge may not help much; practising pausing under pressure may.
              </p>
            )}
          </Card>

          <div className="grid two">
            <Card title="After a mistake" subtitle="Only scenarios that offered a next step after the risky choice count. Mistakes that ended the scenario are excluded, not counted as failures.">
              <Chain
                label="Recovery after a risky choice"
                steps={[
                  { label: "Noticed straight away", value: pct(r.recovery.detectedRate) },
                  { label: "Stopped further risk", value: pct(r.recovery.stoppedRate) },
                  { label: "Reported it", value: pct(r.recovery.reportedRate) },
                  { label: "Kept it quiet", value: pct(r.recovery.concealedRate), tone: "warning" },
                ]}
              />
              <p className="xsmall muted" style={{ marginBottom: 0 }}>
                {r.recovery.opportunities} chances to recover · {r.recovery.withoutOpportunity} mistakes had no next step and are excluded.
              </p>
            </Card>

            <Card title="Pressure context" subtitle="Risky-decision rate when each pressure was present versus absent, across everyone in scope.">
              <div className="table-wrap" tabIndex={0} role="region" aria-label="Pressure context table">
                <table className="data">
                  <caption className="sr-only">Risky decision rate with and without each pressure</caption>
                  <thead>
                    <tr>
                      <th>Pressure</th>
                      <th className="num">With it</th>
                      <th className="num">Without it</th>
                      <th className="num">Difference</th>
                    </tr>
                  </thead>
                  <tbody>
                    {contexts.map((c) => (
                      <tr key={c.id}>
                        <td>{c.name}</td>
                        {c.suppressed ? (
                          <td colSpan={3} className="xsmall muted">
                            Hidden — too few learners
                          </td>
                        ) : (
                          <>
                            <td className="num">
                              {pct(c.unsafeRate)} <span className="xsmall muted">of {c.decisions}</span>
                            </td>
                            <td className="num">{pct(c.withoutUnsafeRate)}</td>
                            <td className="num">
                              <SignedGap gap={c.gap} />
                            </td>
                          </>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          </div>
        </>
      )}

      <Card title="Refresher effectiveness" subtitle="Before → refresher → after → retention, for people who completed a refresher versus people who were offered it after a mistake and didn't take it." className="flush">
        <div className="table-wrap" tabIndex={0} role="region" aria-label="Refresher effectiveness table">
          <table className="data">
            <caption className="sr-only">Change in safe decisions for the refresher's skills, completers versus comparison group</caption>
            <thead>
              <tr>
                <th>Refresher</th>
                <th className="num">Completed: change</th>
                <th className="num">Retention</th>
                <th className="num">Not completed: change</th>
                <th className="num">Difference</th>
                <th>Reading</th>
              </tr>
            </thead>
            <tbody>
              {r.interventions.map((m) => (
                <tr key={m.moduleId}>
                  <td>
                    {m.title}
                    <div className="xsmall muted">{m.skills.map((s) => s.name).join(", ")}</div>
                  </td>
                  <td className="num">{m.completed.suppressed ? <span className="xsmall muted">Hidden</span> : <GroupChange group={m.completed} />}</td>
                  <td className="num">
                    {m.completed.suppressed || !m.completed.retention?.learners ? "—" : `${pct(m.completed.retention.safeRate)} (${m.completed.retention.learners})`}
                  </td>
                  <td className="num">{m.notCompleted.suppressed ? <span className="xsmall muted">Hidden</span> : <GroupChange group={m.notCompleted} />}</td>
                  <td className="num">{signedPoints(m.differenceInChange)}</td>
                  <td>
                    <span className={`badge ${ASSESSMENT[m.assessment].badge}`}>{ASSESSMENT[m.assessment].label}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <ul className="xsmall muted" style={{ margin: "12px 16px 16px", paddingLeft: 18 }}>
          {r.interventionCaveats.map((c) => (
            <li key={c}>{c}</li>
          ))}
          <li>A reading needs at least {r.interventions[0]?.minimumSample ?? 10} people in each group. None of this establishes cause and effect.</li>
        </ul>
      </Card>
    </>
  );
}

function GroupChange({ group }: { group: InterventionGroup }) {
  return (
    <span>
      {signedPoints(group.change)}
      <div className="xsmall muted">
        {pct(group.beforeSafeRate)} → {pct(group.afterSafeRate)} · {group.learners} people
      </div>
    </span>
  );
}

function sum(a: number | null, b: number | null): number | null {
  return a === null && b === null ? null : (a ?? 0) + (b ?? 0);
}

// --- Scenario intelligence ------------------------------------------------------------------------

interface IntelligenceRow {
  key: string;
  title: string;
  status: string;
  challengeLevel: number;
  sessions: number;
  observedDifficulty: number | null;
  discrimination: number | null;
  discriminationSessions: number;
  failureConcentration: { optionId: string; label: string; share: number; unsafeChoices: number } | null;
  mostSimilar: { key: string; similarity: number } | null;
  recoveryCoverage: number | null;
  flags: Array<{ flag: string; label: string }>;
}

type IntelligenceReport = ReportMeta & { scenarios: IntelligenceRow[]; pressureCoverage: Array<{ cue: string; name: string; scenarios: string[] }> };

export function ScenarioIntelligencePage() {
  const [period, setPeriod] = useState("365");
  const report = useQuery({ queryKey: ["scenario-intelligence", period], queryFn: () => get<IntelligenceReport>("/reports/scenario-intelligence", periodQuery(period)) });
  if (report.isLoading) return <Loading />;
  if (report.error) return <ErrorNotice error={report.error} />;
  const r = report.data!;
  const reviewable = r.scenarios.filter((s) => s.flags.some((f) => f.flag !== "insufficient_data"));
  return (
    <>
      <PageHeader
        eyebrow="Program"
        title="Scenario intelligence"
        description="Scenarios are measurement instruments. A good one separates safer from less safe decision-making, fails in informative ways, can observe recovery, and doesn't duplicate another."
        actions={<PeriodSelect period={period} setPeriod={setPeriod} />}
      />
      <MetaLine meta={r} />
      {reviewable.length > 0 && (
        <div className="callout">
          <strong>{reviewable.length} scenario version(s) have review prompts.</strong> Prompts come from simple, published thresholds and need a person to decide — they never change content.
        </div>
      )}
      <Card className="flush">
        <div className="table-wrap" tabIndex={0} role="region" aria-label="Scenario measurement table">
          <table className="data">
            <caption className="sr-only">Measurement quality of each scenario version</caption>
            <thead>
              <tr>
                <th>Scenario</th>
                <th>Authored</th>
                <th className="num">Sessions</th>
                <th className="num">Risky first decision</th>
                <th className="num">Discrimination</th>
                <th>Most common risky choice</th>
                <th className="num">Can observe recovery</th>
                <th>Most similar</th>
                <th>Review prompts</th>
              </tr>
            </thead>
            <tbody>
              {r.scenarios.map((s) => (
                <tr key={s.key}>
                  <td>
                    <strong>{s.key}</strong>
                    <div className="xsmall muted">
                      {s.title}
                      {s.status !== "published" ? ` · ${s.status}` : ""}
                    </div>
                  </td>
                  <td>
                    <ChallengeDots level={s.challengeLevel} />
                  </td>
                  <td className="num">{s.sessions}</td>
                  <td className="num">{pct(s.observedDifficulty)}</td>
                  <td className="num">
                    {s.discrimination === null ? <span className="xsmall muted">n={s.discriminationSessions}</span> : s.discrimination.toFixed(2)}
                  </td>
                  <td className="small">{s.failureConcentration ? `${s.failureConcentration.label} (${pct(s.failureConcentration.share)})` : "—"}</td>
                  <td className="num">{pct(s.recoveryCoverage)}</td>
                  <td className="small">{s.mostSimilar ? `${s.mostSimilar.key} (${s.mostSimilar.similarity.toFixed(2)})` : "—"}</td>
                  <td>
                    <div className="tag-list">
                      {s.flags.length === 0 ? (
                        <span className="badge good">None</span>
                      ) : (
                        s.flags.map((f) => (
                          <span key={f.flag} className={`badge ${f.flag === "insufficient_data" ? "" : "warning"}`} title={f.label}>
                            {f.label.split(" — ")[0]}
                          </span>
                        ))
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      <p className="xsmall muted">
        Discrimination is the correlation between a safe first decision in this scenario and the same person's safe-decision share in all other scenarios (shown from 20 sessions). Negative
        values mean people who usually decide safely fail this one more often. "Can observe recovery" is the share of possible first mistakes followed by a chance to report.
      </p>
      <Card title="Pressure coverage" subtitle="How many published scenarios exercise each pressure. Thin coverage limits what the pressure profile can tell anyone.">
        <div className="table-wrap" tabIndex={0} role="region" aria-label="Pressure coverage table">
          <table className="data">
            <caption className="sr-only">Published scenarios per pressure</caption>
            <thead>
              <tr>
                <th>Pressure</th>
                <th className="num">Scenarios</th>
                <th>Which</th>
              </tr>
            </thead>
            <tbody>
              {r.pressureCoverage.map((c) => (
                <tr key={c.cue}>
                  <td>{c.name}</td>
                  <td className="num">{c.scenarios.length === 0 ? <span className="badge warning">0</span> : c.scenarios.length}</td>
                  <td className="small">{c.scenarios.join(", ") || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  );
}

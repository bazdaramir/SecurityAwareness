import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { get } from "../../api/client";
import { Card, ChallengeDots, ClassificationBadge, ErrorNotice, Loading, PageHeader } from "../../components/ui";
import { pct } from "../../lib/format";
import type { ReportMeta } from "./reportTypes";
import { MetaLine, PERIODS, periodQuery } from "./shared";

interface ScenarioRow {
  scenarioVersionId: string;
  key: string;
  version: number;
  title: string;
  status: string;
  domain: string;
  challengeLevel: number;
  sessionsStarted: number;
  sessionsCompleted: number;
  learners: number;
  completionRate: number | null;
  abandonmentRate: number | null;
  safeDecisionRate: number | null;
  unsafeDecisionRate: number | null;
  firstDecisionSafeRate: number | null;
  medianDecisionSeconds: number | null;
  reportRate: number | null;
  subsequentSafeRateAfterUnsafe: number | null;
  subsequentSamples: number;
  calibration: { flag: string; label: string };
}

const FLAG_BADGE: Record<string, string> = {
  within_expected_range: "good",
  insufficient_data: "",
  possibly_too_easy: "warning",
  review_for_ambiguity_or_difficulty: "warning",
  review_length_or_clarity: "warning",
  difficulty_miscalibrated: "warning",
};

export function ScenarioEffectivenessPage() {
  const [period, setPeriod] = useState("365");
  const report = useQuery({ queryKey: ["scenario-effectiveness", period], queryFn: () => get<ReportMeta & { scenarios: ScenarioRow[] }>("/reports/scenarios", periodQuery(period)) });
  if (report.isLoading) return <Loading />;
  if (report.error) return <ErrorNotice error={report.error} />;
  const r = report.data!;
  const flagged = r.scenarios.filter((s) => FLAG_BADGE[s.calibration.flag] === "warning");
  return (
    <>
      <PageHeader
        eyebrow="Program"
        title="Scenario effectiveness"
        description="Scenarios are measured too. A scenario everyone passes instantly may be too obvious; one almost everyone fails may be ambiguous or unrealistic."
        actions={
          <select className="input" value={period} onChange={(e) => setPeriod(e.target.value)} aria-label="Period">
            {PERIODS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        }
      />
      <MetaLine meta={r} />
      {flagged.length > 0 && (
        <div className="callout">
          <strong>{flagged.length} scenario version(s) flagged for review.</strong> Flags are prompts for human review based on simple thresholds — not verdicts.
        </div>
      )}
      <Card className="flush">
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>Scenario</th>
                <th>Challenge</th>
                <th className="num">Sessions</th>
                <th className="num">Completed</th>
                <th className="num">Safe first decision</th>
                <th className="num">Risky decisions</th>
                <th className="num">Median decision</th>
                <th className="num">Reported</th>
                <th className="num" title="After a risky decision here, how often the same learner's next decision on that skill (elsewhere) was safe. Observational.">Next time safe*</th>
                <th>Calibration</th>
              </tr>
            </thead>
            <tbody>
              {r.scenarios.map((s) => (
                <tr key={s.scenarioVersionId}>
                  <td>
                    <Link to={`/program/scenarios/${s.scenarioVersionId}`}>{s.title}</Link>
                    <div className="xsmall muted mono">
                      {s.key} v{s.version} · {s.status}
                    </div>
                  </td>
                  <td>
                    <ChallengeDots level={s.challengeLevel} />
                  </td>
                  <td className="num">{s.sessionsStarted}</td>
                  <td className="num">{pct(s.completionRate)}</td>
                  <td className="num">{pct(s.firstDecisionSafeRate)}</td>
                  <td className="num">{pct(s.unsafeDecisionRate)}</td>
                  <td className="num">{s.medianDecisionSeconds === null ? "—" : `${s.medianDecisionSeconds}s`}</td>
                  <td className="num">{pct(s.reportRate)}</td>
                  <td className="num">
                    {pct(s.subsequentSafeRateAfterUnsafe)}
                    {s.subsequentSamples > 0 && <div className="xsmall muted">n={s.subsequentSamples}</div>}
                  </td>
                  <td>
                    <span className={`badge ${FLAG_BADGE[s.calibration.flag] ?? ""}`} style={{ whiteSpace: "normal" }}>
                      {FLAG_BADGE[s.calibration.flag] === "good" ? "✓ " : FLAG_BADGE[s.calibration.flag] === "warning" ? "⚑ " : ""}
                      {s.calibration.label}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      <p className="xsmall muted">* Observational association, not a causal measure of the scenario's impact.</p>
    </>
  );
}

interface ScenarioDetail extends ReportMeta {
  scenario: { key: string; version: number; title: string; status: string; difficulty: Record<string, number>; challengeLevel: number };
  summary: ScenarioRow | null;
  nodes: Array<{
    nodeId: string;
    prompt: string;
    artifactType: string;
    cues: Array<{ id: string; name: string }>;
    responses: number;
    options: Array<{ optionId: string; label: string; classification: string; count: number; share: number | null; medianDecisionSeconds: number | null; inspectedBeforeShare: number | null }>;
  }>;
}

const DIFFICULTY_LABELS: Record<string, string> = {
  cueSubtlety: "Warning signs hidden",
  contextRealism: "Resembles normal work",
  ambiguity: "Competing legitimate signals",
  urgencyPressure: "Time pressure",
  authorityPressure: "Authority pressure",
  socialPressure: "Social pressure",
  technicalComplexity: "Technical complexity",
};

export function ScenarioDetailPage() {
  const { versionId } = useParams();
  const detail = useQuery({ queryKey: ["scenario-detail", versionId], queryFn: () => get<ScenarioDetail>(`/reports/scenarios/${versionId}`, periodQuery("365")) });
  if (detail.isLoading) return <Loading />;
  if (detail.error) return <ErrorNotice error={detail.error} />;
  const d = detail.data!;
  return (
    <>
      <PageHeader eyebrow={`${d.scenario.key} · version ${d.scenario.version} · ${d.scenario.status}`} title={d.scenario.title} actions={<Link className="btn" to="/program/scenarios">All scenarios</Link>} />
      <MetaLine meta={d} />
      <div className="grid sidebar-right">
        <div className="stack" style={{ gap: 16 }}>
          {d.nodes.map((node) => (
            <Card key={node.nodeId} title={node.prompt} subtitle={`${node.artifactType.replace("_", " ")} · ${node.responses} responses${node.cues.length ? ` · ${node.cues.map((c) => c.name).join(", ")}` : ""}`}>
              {node.responses === 0 ? (
                <p className="small muted">No responses in this period.</p>
              ) : (
                <div className="stack">
                  {node.options.map((o) => (
                    <div key={o.optionId} className="stack tight" style={{ gap: 4 }}>
                      <div className="row between small" style={{ alignItems: "flex-start" }}>
                        <span style={{ maxWidth: "60%" }}>{o.label}</span>
                        <span className="row" style={{ gap: 8 }}>
                          <ClassificationBadge classification={o.classification} />
                          <span className="tabular" style={{ minWidth: 44, textAlign: "right" }}>
                            {pct(o.share)}
                          </span>
                        </span>
                      </div>
                      <div style={{ height: 8, background: "var(--surface-sunken)", borderRadius: 4 }}>
                        <div style={{ width: `${(o.share ?? 0) * 100}%`, height: "100%", background: "var(--series-1)", borderRadius: 4 }} />
                      </div>
                      <span className="xsmall muted">
                        {o.count} chose this{o.medianDecisionSeconds !== null ? ` · median ${o.medianDecisionSeconds}s` : ""}
                        {o.inspectedBeforeShare !== null ? ` · ${pct(o.inspectedBeforeShare)} checked details first` : ""}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          ))}
        </div>
        <div className="stack" style={{ gap: 16 }}>
          <Card title="Authored difficulty">
            <ChallengeDots level={d.scenario.challengeLevel} />
            <dl className="kv" style={{ marginTop: 10 }}>
              {Object.entries(d.scenario.difficulty).map(([k, v]) => (
                <FragmentKV key={k} label={DIFFICULTY_LABELS[k] ?? k} value={`${v} / 5`} />
              ))}
            </dl>
          </Card>
          {d.summary && (
            <Card title="Calibration">
              <p className="small">{d.summary.calibration.label}</p>
              <dl className="kv" style={{ marginTop: 10 }}>
                <FragmentKV label="Sessions" value={String(d.summary.sessionsStarted)} />
                <FragmentKV label="Abandoned" value={pct(d.summary.abandonmentRate)} />
                <FragmentKV label="Safe first decision" value={pct(d.summary.firstDecisionSafeRate)} />
                <FragmentKV label="Risky decisions" value={pct(d.summary.unsafeDecisionRate)} />
              </dl>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}

function FragmentKV({ label, value }: { label: string; value: string }) {
  return (
    <>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </>
  );
}

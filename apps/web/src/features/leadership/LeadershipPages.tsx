import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { get } from "../../api/client";
import { LineChart, monthLabels } from "../../components/charts";
import { Card, ErrorNotice, Loading, PageHeader, Suppressed } from "../../components/ui";
import { date, pct, titleCase } from "../../lib/format";
import type { Change, Rates, ReportMeta, SkillDist, Suppressible, Theme, TrendPoint } from "../program/reportTypes";
import { BehaviorTrend, ChangeCard, Delta, MetaLine, PERIODS, periodQuery, SkillDistributionCard, ThemesCard } from "../program/shared";

interface Maturity {
  stage: number;
  stageName: string;
  notes: string;
  assessedAt: string;
  assessedBy: string;
}

interface LeadershipReport extends ReportMeta {
  indicators: Suppressible<{ current: Rates; previous: Rates | null }>;
  participation: { participationRate: number | null; completionRate: number | null; participants: number; activeLearners: number };
  themes: Theme[];
  skillGaps: Array<Extract<SkillDist, { suppressed: false }>>;
  skillStateFreshness: { oldestComputedAt: string | null; newestComputedAt: string | null };
  change: Change;
  remediation: Suppressible<{ learners: number; reassessments: number; secureHandlingRate: number | null }>;
  trend: TrendPoint[];
  outcomeIndicators: Array<{ month: string; indicator: string; value: number; source: string; notes: string }>;
  maturity: Maturity | null;
}

export function LeadershipPage() {
  const [period, setPeriod] = useState("90");
  const report = useQuery({ queryKey: ["leadership", period], queryFn: () => get<LeadershipReport>("/reports/leadership", periodQuery(period)) });
  if (report.isLoading) return <Loading />;
  if (report.error) return <ErrorNotice error={report.error} />;
  const r = report.data!;
  const months = [...new Set(r.outcomeIndicators.map((i) => i.month))].sort();
  const indicatorIds = [...new Set(r.outcomeIndicators.map((i) => i.indicator))];

  return (
    <>
      <PageHeader
        eyebrow="Leadership"
        title="Human risk"
        description="Organization-level indicators of cybersecurity behavior, the themes behind them, and whether the program is changing them."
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

      {r.indicators.suppressed ? (
        <Card>
          <Suppressed reason={r.indicators.reason} />
        </Card>
      ) : (
        <div className="grid four">
          {(
            [
              ["Safe decisions", "safeDecisionRate", true],
              ["Reported when possible", "reportRate", true],
              ["Clicked risky link/attachment", "clickRate", false],
              ["Shared credentials or MFA", "disclosureRate", false],
            ] as const
          ).map(([label, key, higher]) => {
            const indicators = r.indicators as Extract<LeadershipReport["indicators"], { suppressed: false }>;
            return (
              <div key={key} className="card stat">
                <span className="label">{label}</span>
                <span className="value">{pct(indicators.current[key])}</span>
                <Delta current={indicators.current[key]} previous={indicators.previous?.[key] ?? null} higherIsBetter={higher} />
              </div>
            );
          })}
        </div>
      )}

      <div className="grid two">
        <BehaviorTrend trend={r.trend} title="Behavior trend" />
        <ThemesCard themes={r.themes} title="Top human-risk themes" />
      </div>

      <div className="grid two">
        <SkillDistributionCard skills={r.skillGaps} freshness={r.skillStateFreshness} title="Largest skill gaps" />
        <div className="stack" style={{ gap: 16 }}>
          <ChangeCard change={r.change} />
          <Card title="Targeted follow-up" subtitle="Reassessments recommended after a risky decision">
            {r.remediation.suppressed ? (
              <Suppressed reason={r.remediation.reason} />
            ) : (
              <p>
                <strong style={{ fontSize: "1.4rem" }}>{pct(r.remediation.secureHandlingRate)}</strong>{" "}
                <span className="secondary small">of {r.remediation.reassessments} follow-up scenarios were handled safely.</span>
              </p>
            )}
          </Card>
        </div>
      </div>

      <div className="grid two">
        <Card title="Operational indicators" subtitle="Entered by the program team from security operations. Context — correlation with training is not causation.">
          {months.length === 0 ? (
            <p className="small muted">No indicators recorded yet. Program administrators can add monthly figures.</p>
          ) : (
            <LineChart
              caption="Monthly operational indicators"
              labels={monthLabels(months)}
              yMax={Math.max(10, ...r.outcomeIndicators.map((i) => i.value)) * 1.1}
              format={(v) => Math.round(v).toLocaleString()}
              series={indicatorIds.slice(0, 3).map((id, i) => ({
                id,
                label: titleCase(id),
                color: `var(--series-${i + 1})`,
                values: months.map((m) => r.outcomeIndicators.find((x) => x.month === m && x.indicator === id)?.value ?? null),
              }))}
            />
          )}
        </Card>
        <MaturityCard maturity={r.maturity} />
      </div>
    </>
  );
}

function MaturityCard({ maturity }: { maturity: Maturity | null }) {
  const stages = ["No Security Awareness", "Compliance Focused", "Promoting Awareness & Behavior Change", "Long-term Sustainment & Culture Change", "Metrics Framework"];
  return (
    <Card title="Program maturity" subtitle="Self-assessed against the SANS Security Awareness Maturity Model. Describes the program, never individuals.">
      {!maturity ? (
        <p className="small muted">No assessment recorded yet.</p>
      ) : (
        <div className="stack">
          <ol className="stack tight" style={{ margin: 0, paddingLeft: 0, listStyle: "none" }}>
            {stages.map((name, i) => (
              <li key={name} className="row" style={{ flexWrap: "nowrap" }}>
                <span
                  style={{
                    width: 22,
                    height: 22,
                    borderRadius: "50%",
                    display: "inline-grid",
                    placeItems: "center",
                    fontSize: 12,
                    fontWeight: 600,
                    background: i + 1 <= maturity.stage ? "var(--accent)" : "var(--surface-sunken)",
                    color: i + 1 <= maturity.stage ? "var(--accent-ink)" : "var(--ink-2)",
                    flex: "none",
                  }}
                >
                  {i + 1}
                </span>
                <span className="small" style={{ fontWeight: i + 1 === maturity.stage ? 600 : 400, color: i + 1 === maturity.stage ? "var(--ink)" : "var(--ink-2)" }}>
                  {name}
                  {i + 1 === maturity.stage ? " — current" : ""}
                </span>
              </li>
            ))}
          </ol>
          <p className="small secondary">{maturity.notes}</p>
          <p className="xsmall muted">
            Assessed by {maturity.assessedBy} on {date(maturity.assessedAt)}
          </p>
        </div>
      )}
    </Card>
  );
}

interface ExecutiveReport extends ReportMeta {
  suppressed: boolean;
  kpis: Array<{ label: string; current: number | null; previous: number | null; delta: number | null; direction: string; assessment: string }>;
  themes: Array<{ name: string; unsafeRate: number | null }>;
  impact: Change;
  actions: string[];
  maturity: Maturity | null;
}

export function ExecutivePage() {
  const report = useQuery({ queryKey: ["executive"], queryFn: () => get<ExecutiveReport>("/reports/executive", periodQuery("90")) });
  if (report.isLoading) return <Loading />;
  if (report.error) return <ErrorNotice error={report.error} />;
  const r = report.data!;
  return (
    <>
      <PageHeader eyebrow="Executive summary · last 90 days" title="Security behavior at a glance" description="Organization-level only. No individual results are shown." />
      {r.suppressed ? (
        <Card>
          <Suppressed reason="Not enough participation in this period to report organization-level results." />
        </Card>
      ) : (
        <>
          <div className="grid four">
            {r.kpis.map((k) => (
              <div key={k.label} className="card stat">
                <span className="label">{k.label}</span>
                <span className="value">{pct(k.current)}</span>
                <span className={`delta ${k.assessment === "improving" ? "up-good" : k.assessment === "worsening" ? "down-bad" : ""}`}>
                  {k.assessment === "improving" ? "▲ Improving" : k.assessment === "worsening" ? "▼ Worsening" : "No material change"}
                  {k.previous !== null ? ` (was ${pct(k.previous)})` : ""}
                </span>
              </div>
            ))}
          </div>
          <div className="grid three">
            <Card title="Main risk themes">
              <ol className="stack tight" style={{ margin: 0, paddingLeft: 18 }}>
                {r.themes.map((t) => (
                  <li key={t.name}>
                    <strong>{t.name}</strong> <span className="small muted">— {pct(t.unsafeRate)} of decisions risky</span>
                  </li>
                ))}
              </ol>
            </Card>
            <Card title="Program impact">
              {r.impact.suppressed ? (
                <Suppressed reason={r.impact.reason} />
              ) : (
                <p>
                  <strong style={{ fontSize: "1.6rem" }}>{pct(r.impact.improvedShare)}</strong>
                  <br />
                  <span className="small secondary">of tracked learner skills improved since first assessed.</span>
                </p>
              )}
            </Card>
            <Card title="Program maturity">
              {r.maturity ? (
                <p>
                  <strong>Stage {r.maturity.stage} of 5</strong>
                  <br />
                  <span className="small secondary">{r.maturity.stageName} (self-assessed {date(r.maturity.assessedAt)})</span>
                </p>
              ) : (
                <p className="small muted">Not yet assessed.</p>
              )}
            </Card>
          </div>
          <Card title="Suggested actions" subtitle="Rule-based suggestions from the indicators above — for discussion, not conclusions">
            <ul className="stack tight" style={{ margin: 0, paddingLeft: 18 }}>
              {r.actions.map((a) => (
                <li key={a}>{a}</li>
              ))}
            </ul>
          </Card>
        </>
      )}
      <MetaLine meta={r} />
    </>
  );
}

interface TeamReport extends ReportMeta {
  departments: Array<{ id: string; name: string }>;
  participation: Suppressible<{ activeLearners: number; participationRate: number | null; completionRate: number | null }>;
  behavior: Suppressible<Rates>;
  trend: TrendPoint[];
  themes: Theme[];
  skills: SkillDist[];
  skillStateFreshness: { oldestComputedAt: string | null; newestComputedAt: string | null };
}

export function TeamPage() {
  const [period, setPeriod] = useState("180");
  const [departmentId, setDepartmentId] = useState("");
  const query = { ...periodQuery(period), departmentId: departmentId || undefined };
  const report = useQuery({ queryKey: ["team", query], queryFn: () => get<TeamReport>("/reports/team", query) });
  if (report.isLoading) return <Loading />;
  if (report.error) return <ErrorNotice error={report.error} />;
  const r = report.data!;
  return (
    <>
      <PageHeader
        eyebrow="My team"
        title="Team patterns"
        description="Group-level patterns to help you support your team. Individual results are not available here, and small groups are hidden."
        actions={
          <>
            <select className="input" value={departmentId} onChange={(e) => setDepartmentId(e.target.value)} aria-label="Department">
              <option value="">All my departments</option>
              {r.departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
            <select className="input" value={period} onChange={(e) => setPeriod(e.target.value)} aria-label="Period">
              {PERIODS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </>
        }
      />
      <MetaLine meta={r} />
      {r.behavior.suppressed ? (
        <Card>
          <Suppressed reason={r.behavior.reason} />
        </Card>
      ) : (
        <div className="grid four">
          <div className="card stat">
            <span className="label">Participation</span>
            <span className="value">{r.participation.suppressed ? "—" : pct(r.participation.participationRate)}</span>
          </div>
          <div className="card stat">
            <span className="label">Safe decisions</span>
            <span className="value">{pct(r.behavior.safeDecisionRate)}</span>
          </div>
          <div className="card stat">
            <span className="label">Reported when possible</span>
            <span className="value">{pct(r.behavior.reportRate)}</span>
          </div>
          <div className="card stat">
            <span className="label">Verified independently</span>
            <span className="value">{pct(r.behavior.verificationRate)}</span>
          </div>
        </div>
      )}
      <div className="grid two">
        <BehaviorTrend trend={r.trend} />
        <ThemesCard themes={r.themes} title="Where your team finds it harder" />
      </div>
      <SkillDistributionCard skills={r.skills} freshness={r.skillStateFreshness} />
      <div className="callout small">
        <strong>Supporting your team:</strong> encourage short, regular practice and make reporting feel welcome. Recognize improvement rather than singling out mistakes.
      </div>
    </>
  );
}

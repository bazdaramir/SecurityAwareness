import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { get } from "../../api/client";
import { Card, ErrorNotice, Loading, PageHeader, Suppressed } from "../../components/ui";
import { num, pct } from "../../lib/format";
import type { BehaviorFull, Change, ReportMeta, SkillDist, Suppressible, Theme, TrendPoint } from "./reportTypes";
import { BehaviorTrend, ChangeCard, MetaLine, PERIODS, periodQuery, RateTile, SkillDistributionCard, ThemesCard } from "./shared";

interface ProgramReport extends ReportMeta {
  filters: {
    departments: Array<{ id: string; name: string }>;
    jobRoles: string[];
    campaigns: Array<{ id: string; name: string }>;
    domains: Array<{ id: string; name: string }>;
    scenarios: Array<{ key: string; title: string }>;
  };
  process: { activeLearners: number; participants: number; participationRate: number | null; sessionsStarted: number; sessionsCompleted: number; completionRate: number | null; abandonmentRate: number | null; trainingCompletions: number };
  engagement: { feedbackViews: number; feedbackViewRate: number | null; recommendationExplanationViews: number; trainingViews: number; sessionsPerParticipant: number | null };
  behavior: Suppressible<BehaviorFull>;
  skills: { distribution: SkillDist[]; freshness: { oldestComputedAt: string | null; newestComputedAt: string | null }; change: Change };
  trend: TrendPoint[];
  themes: Theme[];
  domains: Array<{ domain: string; name: string } & Suppressible<{ sessions: number; learners: number; safeDecisionRate: number | null; unsafeDecisionRate: number | null }>>;
  departments: Array<{ departmentId: string | null; name: string } & Suppressible<{ learners: number; safeDecisionRate: number | null; reportRate: number | null }>>;
}

export function ProgramPage() {
  const [period, setPeriod] = useState("180");
  const [filters, setFilters] = useState({ departmentId: "", jobRole: "", domain: "", scenarioKey: "", campaignId: "" });
  const query = { ...periodQuery(period), ...Object.fromEntries(Object.entries(filters).filter(([, v]) => v)) };
  const report = useQuery({ queryKey: ["program", query], queryFn: () => get<ProgramReport>("/reports/program", query), placeholderData: (prev) => prev });

  if (report.isLoading && !report.data) return <Loading />;
  if (report.error) return <ErrorNotice error={report.error} />;
  const r = report.data!;
  const set = (key: keyof typeof filters) => (e: React.ChangeEvent<HTMLSelectElement>) => setFilters((f) => ({ ...f, [key]: e.target.value }));

  return (
    <>
      <PageHeader eyebrow="Program" title="Program overview" description="Is the program changing security behavior? Metrics are separated into layers — completion alone is never treated as effectiveness." />

      <div className="card filters" role="search" aria-label="Report filters">
        <label className="field">
          Period
          <select className="input" value={period} onChange={(e) => setPeriod(e.target.value)}>
            {PERIODS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          Department
          <select className="input" value={filters.departmentId} onChange={set("departmentId")}>
            <option value="">All departments</option>
            {r.filters.departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          Role
          <select className="input" value={filters.jobRole} onChange={set("jobRole")}>
            <option value="">All roles</option>
            {r.filters.jobRoles.map((j) => (
              <option key={j}>{j}</option>
            ))}
          </select>
        </label>
        <label className="field">
          Topic
          <select className="input" value={filters.domain} onChange={set("domain")}>
            <option value="">All topics</option>
            {r.filters.domains.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          Scenario
          <select className="input" value={filters.scenarioKey} onChange={set("scenarioKey")}>
            <option value="">All scenarios</option>
            {r.filters.scenarios.map((s) => (
              <option key={s.key} value={s.key}>
                {s.title}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          Campaign
          <select className="input" value={filters.campaignId} onChange={set("campaignId")}>
            <option value="">Any</option>
            {r.filters.campaigns.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        {report.isFetching && <span className="spinner" aria-label="Updating" />}
      </div>
      <MetaLine meta={r} />

      <section className="stack" aria-labelledby="behavior-h">
        <h2 id="behavior-h">Behavior <span className="small muted">— what people did in simulations</span></h2>
        {r.behavior.suppressed ? (
          <Card>
            <Suppressed reason={r.behavior.reason} />
          </Card>
        ) : (
          <>
            <div className="grid four">
              <RateTile label="Safe decisions" value={r.behavior.safeDecisionRate} previous={r.behavior.previousPeriod?.safeDecisionRate ?? null} higherIsBetter hint={`${num(r.behavior.decisions)} decisions`} />
              <RateTile label="Reported when possible" value={r.behavior.reportRate.rate} previous={r.behavior.previousPeriod?.reportRate ?? null} higherIsBetter hint={`${r.behavior.reportRate.sessions} of ${r.behavior.reportRate.opportunities} sessions`} />
              <RateTile label="Clicked a risky link or attachment" value={r.behavior.clickRate.rate} previous={r.behavior.previousPeriod?.clickRate ?? null} higherIsBetter={false} hint={`${r.behavior.clickRate.sessions} of ${r.behavior.clickRate.opportunities} sessions`} />
              <RateTile label="Shared credentials or MFA" value={r.behavior.disclosureRate.rate} previous={r.behavior.previousPeriod?.disclosureRate ?? null} higherIsBetter={false} hint={`${r.behavior.disclosureRate.sessions} of ${r.behavior.disclosureRate.opportunities} sessions`} />
            </div>
            <div className="grid four">
              <RateTile label="Verified independently" value={r.behavior.verificationRate.rate} higherIsBetter hint={`${r.behavior.verificationRate.sessions} of ${r.behavior.verificationRate.opportunities} sessions`} />
              <RateTile label="Checked details before deciding" value={r.behavior.inspectedBeforeDecidingRate} higherIsBetter />
              <div className="card stat">
                <span className="label">Median time to report decision</span>
                <span className="value">{r.behavior.medianSecondsToReportDecision === null ? "—" : `${r.behavior.medianSecondsToReportDecision}s`}</span>
                <span className="xsmall muted">Within simulations</span>
              </div>
              <div className="card stat">
                <span className="label">Learners with a repeated error pattern</span>
                <span className="value">{num(r.behavior.learnersWithRepeatedErrorPattern)}</span>
                <span className="xsmall muted">2+ risky decisions under the same cue</span>
              </div>
            </div>
          </>
        )}
      </section>

      <div className="grid two">
        <BehaviorTrend trend={r.trend} />
        <ThemesCard themes={r.themes} />
      </div>

      <section className="stack" aria-labelledby="skills-h">
        <h2 id="skills-h">Skills <span className="small muted">— what the evidence says about capability</span></h2>
        <div className="grid two">
          <SkillDistributionCard skills={r.skills.distribution} freshness={r.skills.freshness} />
          <ChangeCard change={r.skills.change} />
        </div>
      </section>

      <div className="grid two">
        <Card title="By topic" className="flush">
          <table className="data">
            <thead>
              <tr>
                <th>Topic</th>
                <th className="num">Sessions</th>
                <th className="num">Safe</th>
                <th className="num">Risky</th>
              </tr>
            </thead>
            <tbody>
              {r.domains.map((d) => (
                <tr key={d.domain}>
                  <td>{d.name}</td>
                  {d.suppressed ? (
                    <td colSpan={3} className="xsmall muted">
                      Hidden (small group)
                    </td>
                  ) : (
                    <>
                      <td className="num">{d.sessions}</td>
                      <td className="num">{pct(d.safeDecisionRate)}</td>
                      <td className="num">{pct(d.unsafeDecisionRate)}</td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
        <Card title="By department" className="flush">
          <table className="data">
            <thead>
              <tr>
                <th>Department</th>
                <th className="num">Learners</th>
                <th className="num">Safe</th>
                <th className="num">Reported</th>
              </tr>
            </thead>
            <tbody>
              {r.departments.map((d) => (
                <tr key={d.departmentId ?? "none"}>
                  <td>{d.name}</td>
                  {d.suppressed ? (
                    <td colSpan={3} className="xsmall muted">
                      Hidden (small group)
                    </td>
                  ) : (
                    <>
                      <td className="num">{d.learners}</td>
                      <td className="num">{pct(d.safeDecisionRate)}</td>
                      <td className="num">{pct(d.reportRate)}</td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </div>

      <div className="grid two">
        <Card title="Engagement" subtitle="Interaction with learning, not proof of effectiveness">
          <dl className="kv">
            <dt>Feedback read</dt>
            <dd>{pct(r.engagement.feedbackViewRate)} of decisions</dd>
            <dt>Sessions per participant</dt>
            <dd>{r.engagement.sessionsPerParticipant ?? "—"}</dd>
            <dt>“Why this scenario?” opened</dt>
            <dd>{num(r.engagement.recommendationExplanationViews)}</dd>
            <dt>Refreshers opened</dt>
            <dd>{num(r.engagement.trainingViews)}</dd>
          </dl>
        </Card>
        <Card title="Process" subtitle="Participation and completion — necessary, not sufficient">
          <dl className="kv">
            <dt>Active learners</dt>
            <dd>{num(r.process.activeLearners)}</dd>
            <dt>Participated</dt>
            <dd>
              {num(r.process.participants)} ({pct(r.process.participationRate)})
            </dd>
            <dt>Sessions started</dt>
            <dd>{num(r.process.sessionsStarted)}</dd>
            <dt>Completion rate</dt>
            <dd>{pct(r.process.completionRate)}</dd>
            <dt>Abandoned</dt>
            <dd>{pct(r.process.abandonmentRate)}</dd>
            <dt>Refreshers completed</dt>
            <dd>{num(r.process.trainingCompletions)}</dd>
          </dl>
        </Card>
      </div>
    </>
  );
}

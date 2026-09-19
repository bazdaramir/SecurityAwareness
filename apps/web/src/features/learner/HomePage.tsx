import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { get, post } from "../../api/client";
import { Card, ChallengeDots, Empty, ErrorNotice, LevelMeter, Loading, OutcomeBadge, PageHeader, TrendBadge, type Level } from "../../components/ui";
import { date, relativeDays } from "../../lib/format";

export interface RecommendationDto {
  id: string;
  createdAt: string;
  primaryRule: string;
  explanation: string;
  reasons: string[];
  focusSkills: Array<{ id: string; name: string }>;
  focusCues: Array<{ id: string; name: string }>;
  scenario: { key: string; title: string; summary: string; domain: string; domainName: string; estimatedMinutes: number; challengeLevel: number };
  trainingModule: { id: string; title: string; durationMinutes: number } | null;
}

interface SkillSummary {
  id: string;
  name: string;
  level: Level;
  levelLabel: string;
  trend: string;
}

interface HomeDto {
  user: { displayName: string };
  recommendation: RecommendationDto | null;
  inProgress: Array<{ sessionId: string; key: string; title: string; startedAt: string }>;
  assignments: Array<{ campaign_id: string; campaign_name: string; ends_at: string | null; key: string; title: string; completed: boolean }>;
  recent: Array<{ sessionId: string; key: string; title: string; completedAt: string; outcome: string }>;
  skillSnapshot: { strengths: SkillSummary[]; developmentAreas: SkillSummary[]; improving: SkillSummary[]; assessedSkills: number; totalSkills: number };
}

const RULE_LABELS: Record<string, string> = {
  R1_REMEDIATION_REASSESSMENT: "Follow-up practice",
  R2_CUE_COMBINATION_PATTERN: "Pattern-focused practice",
  R3_WEAK_SKILL: "Skill-building practice",
  R4_BASELINE_COVERAGE: "Getting to know your strengths",
  R5_RETENTION_CHECK: "Keeping skills fresh",
  R6_STRETCH: "Stretch challenge",
};

export function HomePage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const home = useQuery({ queryKey: ["home"], queryFn: () => get<HomeDto>("/learner/home") });
  const start = useMutation({
    mutationFn: (body: { recommendationId: string } | { scenarioKey: string; campaignId?: string }) => post<{ sessionId: string }>("/sessions", body),
    onSuccess: (data) => {
      void queryClient.invalidateQueries({ queryKey: ["home"] });
      navigate(`/practice/${data.sessionId}`);
    },
  });

  if (home.isLoading) return <Loading />;
  if (home.error) return <ErrorNotice error={home.error} />;
  const data = home.data!;
  const rec = data.recommendation;
  const openAssignments = data.assignments.filter((a) => !a.completed);

  return (
    <>
      <PageHeader eyebrow="Practice" title={`Welcome back, ${data.user.displayName.split(" ")[0]}`} description="Short, realistic situations that build safe habits. Your next practice is chosen from your own results." />
      {start.error ? <ErrorNotice error={start.error} /> : null}

      <div className="grid sidebar-right">
        <div className="stack" style={{ gap: 16 }}>
          {data.inProgress.length > 0 && (
            <div className="callout accent row between">
              <span>
                You have an unfinished scenario: <strong>{data.inProgress[0]!.title}</strong>
              </span>
              <Link className="btn primary small" to={`/practice/${data.inProgress[0]!.sessionId}`}>
                Continue
              </Link>
            </div>
          )}

          {rec ? (
            <RecommendationCard rec={rec} onStart={() => start.mutate({ recommendationId: rec.id })} busy={start.isPending} />
          ) : (
            <Card title="Your next practice">
              <Empty>No scenarios are available for you right now.</Empty>
            </Card>
          )}

          {openAssignments.length > 0 && (
            <Card title="Assigned by your security team" subtitle="Part of an organization campaign">
              <div className="stack tight">
                {openAssignments.map((a) => (
                  <div key={`${a.campaign_id}-${a.key}`} className="row between" style={{ padding: "8px 0", borderBottom: "1px solid var(--border)" }}>
                    <div>
                      <div style={{ fontWeight: 500 }}>{a.title}</div>
                      <div className="xsmall muted">
                        {a.campaign_name}
                        {a.ends_at ? ` · by ${date(a.ends_at)}` : ""}
                      </div>
                    </div>
                    <button className="btn small" onClick={() => start.mutate({ scenarioKey: a.key, campaignId: a.campaign_id })} disabled={start.isPending}>
                      Start
                    </button>
                  </div>
                ))}
              </div>
            </Card>
          )}

          <Card title="Recent practice" actions={<Link to="/history" className="small">View all</Link>}>
            {data.recent.length === 0 ? (
              <p className="muted small">Your completed scenarios will appear here.</p>
            ) : (
              <div className="stack tight">
                {data.recent.map((r) => (
                  <div key={r.sessionId} className="row between" style={{ padding: "6px 0" }}>
                    <div>
                      <Link to={`/practice/${r.sessionId}/debrief`} style={{ fontWeight: 500 }}>
                        {r.title}
                      </Link>
                      <div className="xsmall muted">{relativeDays(r.completedAt)}</div>
                    </div>
                    <OutcomeBadge outcome={r.outcome} />
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>

        <div className="stack" style={{ gap: 16 }}>
          <Card title="Your skills" actions={<Link to="/profile" className="small">Full profile</Link>}>
            <SkillSnapshot snapshot={data.skillSnapshot} />
          </Card>
          <HowThisWorks />
        </div>
      </div>
    </>
  );
}

function RecommendationCard({ rec, onStart, busy }: { rec: RecommendationDto; onStart: () => void; busy: boolean }) {
  const [showWhy, setShowWhy] = useState(false);
  return (
    <section className="card stack" style={{ gap: 14, borderTop: "3px solid var(--accent)" }}>
      <div className="row between">
        <span className="badge accent">{RULE_LABELS[rec.primaryRule] ?? "Recommended"}</span>
        <span className="row xsmall muted" style={{ gap: 12 }}>
          <span>{rec.scenario.domainName}</span>
          <span>~{rec.scenario.estimatedMinutes} min</span>
          <ChallengeDots level={rec.scenario.challengeLevel} />
        </span>
      </div>
      <div className="stack tight">
        <h2 style={{ fontSize: "1.35rem" }}>{rec.scenario.title}</h2>
        <p className="secondary">{rec.scenario.summary}</p>
      </div>
      <div className="callout">
        <div className="xsmall muted" style={{ fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.05em", marginBottom: 4 }}>
          Why this scenario?
        </div>
        {rec.explanation}
      </div>
      {rec.focusSkills.length > 0 && (
        <div className="row xsmall">
          <span className="muted">Focus:</span>
          {rec.focusSkills.map((s) => (
            <span key={s.id} className="chip">
              {s.name}
            </span>
          ))}
        </div>
      )}
      <div className="row between">
        <div className="row">
          {rec.trainingModule ? (
            <>
              <Link className="btn primary" to={`/training/${rec.trainingModule.id}?next=${rec.id}`}>
                Start with a {rec.trainingModule.durationMinutes}-minute refresher
              </Link>
              <button className="btn" onClick={onStart} disabled={busy}>
                Skip to scenario
              </button>
            </>
          ) : (
            <button className="btn primary" onClick={onStart} disabled={busy}>
              {busy ? "Starting…" : "Start scenario"}
            </button>
          )}
        </div>
        <button className="btn ghost small" onClick={() => setShowWhy((v) => !v)} aria-expanded={showWhy}>
          {showWhy ? "Hide details" : "How was this chosen?"}
        </button>
      </div>
      {showWhy && <WhyDetails id={rec.id} />}
    </section>
  );
}

interface WhyDto {
  ruleTrace: Array<{ rule: string; matched: boolean; detail: string }>;
  candidateScores: Array<{ scenarioKey: string; score: number; excluded: string | null; factors: Array<{ factor: string; points: number }> }>;
  targetChallenge: number;
  scoringConfigVersion: number;
}

export function WhyDetails({ id }: { id: string }) {
  const why = useQuery({ queryKey: ["why", id], queryFn: () => get<WhyDto>(`/learner/recommendations/${id}`) });
  if (why.isLoading) return <Loading label="Loading the reasoning…" />;
  if (why.error) return <ErrorNotice error={why.error} />;
  const d = why.data!;
  return (
    <div className="stack" style={{ gap: 10 }}>
      <p className="small secondary">
        Recommendations come from transparent rules checked in order — no AI and no hidden score. The first rule that applies sets the focus; scenarios are then compared on
        that focus and a target challenge level of {d.targetChallenge}/5.
      </p>
      <ol className="small" style={{ margin: 0, paddingLeft: 18 }}>
        {d.ruleTrace.map((t, i) => (
          <li key={i} style={{ marginBottom: 4, color: t.matched ? "var(--ink)" : "var(--ink-muted)" }}>
            <strong>{RULE_LABELS[t.rule] ?? t.rule}</strong> {t.matched ? "— applies" : ""}
            <div className="xsmall">{t.detail}</div>
          </li>
        ))}
      </ol>
      <details className="disclosure">
        <summary>Top scenario comparisons</summary>
        <table className="data" style={{ marginTop: 8 }}>
          <thead>
            <tr>
              <th>Scenario</th>
              <th>Factors</th>
              <th className="num">Points</th>
            </tr>
          </thead>
          <tbody>
            {d.candidateScores.map((c) => (
              <tr key={c.scenarioKey}>
                <td className="mono">{c.scenarioKey}</td>
                <td className="xsmall">
                  {c.excluded ? <span className="muted">Skipped: {c.excluded}</span> : c.factors.map((f) => `${f.factor} (${f.points > 0 ? "+" : ""}${f.points})`).join(" · ")}
                </td>
                <td className="num">{c.score}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="xsmall muted" style={{ marginTop: 6 }}>
          Scoring configuration v{d.scoringConfigVersion}
        </p>
      </details>
    </div>
  );
}

function SkillSnapshot({ snapshot }: { snapshot: HomeDto["skillSnapshot"] }) {
  if (snapshot.assessedSkills === 0) {
    return <p className="small secondary">Complete a few scenarios and your skill profile will start to take shape. There's no score to worry about — it's a picture of your habits.</p>;
  }
  const section = (title: string, items: SkillSummary[], empty: string) => (
    <div className="stack tight">
      <h3 className="xsmall muted" style={{ textTransform: "uppercase", letterSpacing: "0.06em" }}>
        {title}
      </h3>
      {items.length === 0 ? (
        <span className="small muted">{empty}</span>
      ) : (
        items.map((s) => (
          <div key={s.id} className="row between" style={{ flexWrap: "nowrap" }}>
            <span className="small">{s.name}</span>
            <LevelMeter level={s.level} compact />
          </div>
        ))
      )}
    </div>
  );
  return (
    <div className="stack">
      {section("Strengths", snapshot.strengths, "Keep practicing to reveal your strengths.")}
      {section("Development areas", snapshot.developmentAreas, "No development areas right now.")}
      {snapshot.improving.length > 0 && (
        <div className="stack tight">
          <h3 className="xsmall muted" style={{ textTransform: "uppercase", letterSpacing: "0.06em" }}>
            Improving
          </h3>
          <div className="row">
            {snapshot.improving.map((s) => (
              <span key={s.id} className="row small" style={{ gap: 6 }}>
                {s.name} <TrendBadge trend="improving" />
              </span>
            ))}
          </div>
        </div>
      )}
      <p className="xsmall muted">
        {snapshot.assessedSkills} of {snapshot.totalSkills} skills have evidence so far.
      </p>
    </div>
  );
}

function HowThisWorks() {
  return (
    <details className="card disclosure">
      <summary>How this works & what is recorded</summary>
      <div className="stack small secondary" style={{ marginTop: 10, gap: 8 }}>
        <p>Each scenario records the choices you make and what you check before deciding. Those decisions are the evidence behind your skill profile.</p>
        <p>Your next scenario is chosen by clear rules based on that evidence — you can always see why.</p>
        <p>Managers and leaders see only group-level patterns, and small groups are hidden. Results exist to support learning, not to rank or penalize anyone.</p>
        <p>Scenarios are simulations: links never open and nothing you choose sends real data anywhere.</p>
      </div>
    </details>
  );
}

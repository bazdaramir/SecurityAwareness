import type { PublicSessionView } from "@awareness/domain";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ApiError, get, post } from "../../api/client";
import { Card, ClassificationBadge, ErrorNotice, LevelMeter, Loading, OutcomeBadge, PageHeader, TrendBadge, type Level } from "../../components/ui";
import { ScenarioPlayer, type PlayerCommand } from "../player/ScenarioPlayer";
import { useTaxonomy } from "../../lib/taxonomy";

export function PracticePage() {
  const { sessionId } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const taxonomy = useTaxonomy();
  const key = ["session", sessionId];
  const session = useQuery({ queryKey: key, queryFn: () => get<{ view: PublicSessionView }>(`/sessions/${sessionId}`) });

  const command = useMutation({
    mutationFn: (cmd: PlayerCommand | { type: "abandon" }) =>
      post<{ view: PublicSessionView }>(`/sessions/${sessionId}/commands`, { expectedSeq: session.data!.view.seq, command: cmd }),
    onSuccess: (data) => {
      queryClient.setQueryData(key, data);
      if (data.view.status !== "in_progress") void queryClient.invalidateQueries({ queryKey: ["home"] });
    },
    onError: (error) => {
      if (error instanceof ApiError && error.status === 409) void session.refetch();
    },
  });

  if (session.isLoading) return <Loading label="Opening scenario…" />;
  if (session.error) return <ErrorNotice error={session.error} />;
  const view = session.data!.view;

  const exit = () => {
    if (window.confirm("Leave this scenario? It will be marked as not finished.")) {
      command.mutate({ type: "abandon" }, { onSuccess: () => navigate("/") });
    }
  };

  return (
    <>
      <PageHeader
        eyebrow={view.status === "in_progress" ? `Decision ${Math.min(view.progress.decisionsMade + 1, Math.max(view.progress.maxDecisionPoints, 1))} · up to ${view.progress.maxDecisionPoints}` : "Scenario"}
        title={view.scenario.title}
        actions={
          view.status === "in_progress" ? (
            <button className="btn ghost" onClick={exit}>
              Exit
            </button>
          ) : (
            <Link className="btn ghost" to="/">
              Back to home
            </Link>
          )
        }
      />
      {command.error && !(command.error instanceof ApiError && command.error.status === 409) ? <ErrorNotice error={command.error} /> : null}
      {view.status === "abandoned" ? (
        <Card>
          <p>This scenario was not finished. You can start it again from the library.</p>
        </Card>
      ) : (
        <ScenarioPlayer
          view={view}
          busy={command.isPending}
          onCommand={(cmd) => command.mutate(cmd)}
          skillName={taxonomy.skillName}
          endActions={
            <>
              <Link className="btn primary" to={`/practice/${sessionId}/debrief`}>
                See your debrief
              </Link>
              <Link className="btn" to="/">
                Back to home
              </Link>
            </>
          }
        />
      )}
    </>
  );
}

interface DebriefDto {
  scenario: { key: string; version: number; title: string };
  result: { safeCount: number; partiallySafeCount: number; unsafeCount: number; outcome: string };
  decisions: Array<{
    nodeId: string;
    optionLabel: string;
    classification: string;
    feedback: { whatHappened: string; why: string; signals: string[]; nextTime: string } | null;
    cues: string[];
    inspectedBefore: string[];
    safestAlternative: { label: string } | null;
  }>;
  learningObjectives: Array<{ id: string; objective: string; expectedOutcome: string }>;
  end: { outcome: string; title: string; summary: string } | null;
  skillsExercised: Array<{ skillId: string; name: string; direction: string; currentLevel: Level; trend: string }>;
  cueNames: Record<string, string>;
  trainingModules: Array<{ id: string; title: string; summary: string; durationMinutes: number }>;
}

export function DebriefPage() {
  const { sessionId } = useParams();
  const debrief = useQuery({ queryKey: ["debrief", sessionId], queryFn: () => get<DebriefDto>(`/sessions/${sessionId}/debrief`) });
  if (debrief.isLoading) return <Loading />;
  if (debrief.error) return <ErrorNotice error={debrief.error} />;
  const d = debrief.data!;
  const hadRisk = d.result.unsafeCount + d.result.partiallySafeCount > 0;

  return (
    <>
      <PageHeader
        eyebrow="Debrief"
        title={d.scenario.title}
        description={hadRisk ? "Every scenario is practice. Here's what to take into your real inbox." : "Well handled. Here's what made the difference."}
        actions={
          <Link to="/" className="btn primary">
            Next practice
          </Link>
        }
      />
      <div className="grid sidebar-right">
        <div className="stack" style={{ gap: 16 }}>
          <Card title="Your decisions" actions={<OutcomeBadge outcome={d.result.outcome} />}>
            <ol className="stack" style={{ margin: 0, paddingLeft: 0, listStyle: "none", gap: 16 }}>
              {d.decisions.map((decision, i) => (
                <li key={decision.nodeId} className="stack tight" style={{ paddingBottom: 14, borderBottom: i < d.decisions.length - 1 ? "1px solid var(--border)" : "none" }}>
                  <div className="row between">
                    <strong>
                      {i + 1}. “{decision.optionLabel}”
                    </strong>
                    <ClassificationBadge classification={decision.classification} />
                  </div>
                  {decision.feedback && <p className="small secondary">{decision.feedback.why}</p>}
                  {decision.feedback && decision.feedback.signals.length > 0 && (
                    <div className="row xsmall">
                      <span className="muted">Signals:</span>
                      {decision.feedback.signals.map((s) => (
                        <span key={s} className="chip">
                          {s}
                        </span>
                      ))}
                    </div>
                  )}
                  {decision.safestAlternative && (
                    <p className="small">
                      <span className="muted">Safest option was: </span>“{decision.safestAlternative.label}”
                    </p>
                  )}
                  {decision.feedback && (
                    <div className="callout accent small">
                      <strong>Next time: </strong>
                      {decision.feedback.nextTime}
                    </div>
                  )}
                  <span className="xsmall muted">
                    {decision.inspectedBefore.length > 0 ? `You checked ${decision.inspectedBefore.length} detail(s) before deciding.` : "You decided without checking details first."}
                    {decision.cues.length > 0 && ` Pressure present: ${decision.cues.map((c) => d.cueNames[c] ?? c).join(", ").toLowerCase()}.`}
                  </span>
                </li>
              ))}
            </ol>
          </Card>
          {d.end && (
            <Card title="Outcome">
              <strong>{d.end.title}</strong>
              <p className="secondary small" style={{ marginTop: 4 }}>
                {d.end.summary}
              </p>
            </Card>
          )}
        </div>
        <div className="stack" style={{ gap: 16 }}>
          {d.trainingModules.length > 0 && (
            <Card title="Short refresher" subtitle="Recommended because of a risky choice — optional">
              <div className="stack tight">
                {d.trainingModules.map((m) => (
                  <Link key={m.id} to={`/training/${m.id}`} className="card" style={{ padding: 12, textDecoration: "none", color: "inherit" }}>
                    <strong className="small">{m.title}</strong>
                    <p className="xsmall muted">
                      {m.durationMinutes} min · {m.summary}
                    </p>
                  </Link>
                ))}
              </div>
            </Card>
          )}
          <Card title="Skills this exercised">
            <div className="stack tight">
              {d.skillsExercised.map((s) => (
                <div key={s.skillId} className="stack tight" style={{ gap: 2, padding: "6px 0" }}>
                  <div className="row between">
                    <span className="small" style={{ fontWeight: 500 }}>
                      {s.name}
                    </span>
                    <span className={`xsmall ${s.direction === "reinforced" ? "" : "muted"}`}>{s.direction === "reinforced" ? "✓ Reinforced" : "Worth practicing"}</span>
                  </div>
                  <div className="row between">
                    <LevelMeter level={s.currentLevel} compact />
                    <TrendBadge trend={s.trend} />
                  </div>
                </div>
              ))}
            </div>
          </Card>
          <Card title="What this scenario practices">
            <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
              {d.learningObjectives.map((o) => (
                <li key={o.id}>{o.expectedOutcome}</li>
              ))}
            </ul>
            <p className="xsmall muted" style={{ marginTop: 8 }}>
              {d.scenario.key} · version {d.scenario.version}
            </p>
          </Card>
        </div>
      </div>
    </>
  );
}

interface TrainingDto {
  id: string;
  title: string;
  summary: string;
  durationMinutes: number;
  keyActions: string[];
  sections: Array<{ heading: string; body: string }>;
  checkYourself: { question: string; answer: string };
  skills: Array<{ id: string; name: string }>;
}

export function TrainingPage() {
  const { moduleId } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const next = params.get("next");
  const training = useQuery({ queryKey: ["training", moduleId], queryFn: () => get<TrainingDto>(`/training/${moduleId}`) });
  const complete = useMutation({
    mutationFn: async () => {
      await post(`/training/${moduleId}/complete`);
      if (next) return post<{ sessionId: string }>("/sessions", { recommendationId: next });
      return null;
    },
    onSuccess: (session) => navigate(session ? `/practice/${session.sessionId}` : "/"),
  });
  if (training.isLoading) return <Loading />;
  if (training.error) return <ErrorNotice error={training.error} />;
  const t = training.data!;
  return (
    <div style={{ maxWidth: 720 }} className="stack">
      <PageHeader eyebrow={`Refresher · ${t.durationMinutes} min`} title={t.title} description={t.summary} />
      <Card title="Key actions">
        <ol className="stack tight" style={{ margin: 0, paddingLeft: 20 }}>
          {t.keyActions.map((a) => (
            <li key={a}>{a}</li>
          ))}
        </ol>
      </Card>
      {t.sections.map((s) => (
        <Card key={s.heading} title={s.heading}>
          <p className="secondary">{s.body}</p>
        </Card>
      ))}
      <Card title="Check yourself">
        <p style={{ fontWeight: 500 }}>{t.checkYourself.question}</p>
        <details className="disclosure" style={{ marginTop: 8 }}>
          <summary>Show a good answer</summary>
          <p className="secondary" style={{ marginTop: 6 }}>
            {t.checkYourself.answer}
          </p>
        </details>
      </Card>
      {complete.error ? <ErrorNotice error={complete.error} /> : null}
      <div className="row">
        <button className="btn primary" onClick={() => complete.mutate()} disabled={complete.isPending}>
          {next ? "Done — start the scenario" : "Done"}
        </button>
        <Link className="btn ghost" to="/">
          Back to home
        </Link>
      </div>
    </div>
  );
}

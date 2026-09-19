import type { PublicSessionView } from "@awareness/domain";
import type { ReactNode } from "react";
import { ClassificationBadge } from "../../components/ui";
import { Artifact } from "./Artifact";

const INSPECT_VERBS: Record<string, string> = {
  sender: "Check the sender",
  link: "Check where the link goes",
  attachment: "Check the attachment",
  header: "Check the message details",
  caller: "Check the caller",
  url: "Check the address",
  request: "Think about the request",
};

export type PlayerCommand = { type: "inspect"; inspectableId: string } | { type: "select_option"; optionId: string } | { type: "continue" };

/**
 * Presentational scenario player shared by the learner experience (server-authoritative) and the
 * Studio preview (client-side engine). It only ever receives the public view.
 */
export function ScenarioPlayer({ view, onCommand, busy, endActions, skillName }: {
  view: PublicSessionView;
  onCommand: (command: PlayerCommand) => void;
  busy: boolean;
  endActions?: ReactNode;
  skillName?: (id: string) => string;
}) {
  const step = view.step;
  return (
    <div className="stack" style={{ gap: 18 }}>
      <div className="callout">
        {view.scenario.context.role && <strong>{view.scenario.context.role}. </strong>}
        {view.scenario.context.setting}
      </div>

      {view.end ? (
        <section className="card stack" style={{ maxWidth: 760 }} aria-live="polite">
          <span className={`badge ${view.end.outcome === "secure" ? "good" : view.end.outcome === "compromised" ? "critical" : "warning"}`} style={{ alignSelf: "flex-start" }}>
            {view.end.outcome === "secure" ? "✓ Secure outcome" : view.end.outcome === "compromised" ? "✕ Compromised" : view.end.outcome === "contained" ? "◐ Contained" : "Outcome"}
          </span>
          <h2>{view.end.title}</h2>
          <p className="secondary">{view.end.summary}</p>
          <div className="row">{endActions}</div>
        </section>
      ) : step ? (
        <div className="grid player-grid">
          <div style={{ minWidth: 0 }}>
            <Artifact artifact={step.artifact} />
          </div>
          <aside className="stack player-aside" style={{ gap: 14 }}>
            {view.feedback ? (
              <FeedbackPanel feedback={view.feedback} onContinue={() => onCommand({ type: "continue" })} busy={busy} skillName={skillName} />
            ) : (
              <>
                {step.inspectables.length > 0 && (
                  <section className="card stack tight">
                    <h3 className="small">Before you decide</h3>
                    <p className="xsmall muted">Checking is optional — it's what you'd do in a real inbox.</p>
                    {step.inspectables.map((i) => (
                      <div key={i.id} className="stack tight" style={{ gap: 4 }}>
                        {i.revealed ? (
                          <div className="callout small" style={{ padding: "8px 10px" }}>
                            <div className="xsmall muted" style={{ fontWeight: 600 }}>
                              {i.label}
                            </div>
                            {i.reveals}
                          </div>
                        ) : (
                          <button
                            className="btn small"
                            style={{ justifyContent: "flex-start", textAlign: "left", whiteSpace: "normal" }}
                            disabled={busy}
                            onClick={() => onCommand({ type: "inspect", inspectableId: i.id })}
                          >
                            🔍 {INSPECT_VERBS[i.kind] ?? "Check"}: {i.label.toLowerCase()}
                          </button>
                        )}
                      </div>
                    ))}
                  </section>
                )}
                <section className="card stack">
                  <h3>{step.prompt}</h3>
                  <div className="stack tight" role="group" aria-label="Your options">
                    {step.options.map((o) => (
                      <button
                        key={o.id}
                        className="btn"
                        style={{ justifyContent: "flex-start", textAlign: "left", whiteSpace: "normal", padding: "10px 12px" }}
                        disabled={busy}
                        onClick={() => onCommand({ type: "select_option", optionId: o.id })}
                      >
                        {o.label}
                      </button>
                    ))}
                  </div>
                </section>
              </>
            )}
          </aside>
        </div>
      ) : null}
    </div>
  );
}

function FeedbackPanel({ feedback, onContinue, busy, skillName }: {
  feedback: NonNullable<PublicSessionView["feedback"]>;
  onContinue: () => void;
  busy: boolean;
  skillName?: (id: string) => string;
}) {
  const f = feedback.content;
  return (
    <section className="card stack" aria-live="polite" style={{ borderTop: `3px solid ${feedback.classification === "safe" ? "var(--good)" : feedback.classification === "unsafe" ? "var(--critical)" : "var(--warning)"}` }}>
      <ClassificationBadge classification={feedback.classification} />
      <div className="xsmall muted">You chose: “{feedback.optionLabel}”</div>
      <div className="stack tight">
        <h3 className="small">What happened</h3>
        <p className="small">{f.whatHappened}</p>
      </div>
      <div className="stack tight">
        <h3 className="small">Why it matters</h3>
        <p className="small">{f.why}</p>
      </div>
      {f.signals.length > 0 && (
        <div className="stack tight">
          <h3 className="small">Signals that were present</h3>
          <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
            {f.signals.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ul>
        </div>
      )}
      <div className="callout accent small">
        <strong>Next time: </strong>
        {f.nextTime}
      </div>
      {f.reinforcedSkills.length > 0 && skillName && (
        <div className="row xsmall">
          <span className="muted">Skills:</span>
          {f.reinforcedSkills.map((s) => (
            <span key={s} className="chip">
              {skillName(s)}
            </span>
          ))}
        </div>
      )}
      <button className="btn primary" onClick={onContinue} disabled={busy} autoFocus>
        Continue
      </button>
    </section>
  );
}

import { Chain, EvidenceBadge, SignedGap, type Evidence } from "../../components/behavior";
import { Card } from "../../components/ui";
import { date, pct } from "../../lib/format";

interface ContextEntryDto {
  contexts: Array<{ id: string; name: string }>;
  decisions: number;
  unsafe: number;
  unsafeRate: number | null;
  comparison: { decisions: number; unsafeRate: number | null };
  gap: number | null;
  pattern: string;
  patternLabel: string;
  evidence: Evidence;
}

export interface BehaviorDto {
  asOf: string;
  skills: Array<{ id: string; name: string; evidence: Evidence }>;
  pressure: { lookbackDays: number; baseline: { decisions: number; unsafeRate: number | null }; weaknesses: ContextEntryDto[]; single: ContextEntryDto[]; pairs: ContextEntryDto[] };
  recovery: {
    mistakes: number;
    opportunities: number;
    detected: number;
    stopped: number;
    reported: number;
    concealed: number;
    evidence: Evidence;
    recent: Array<{ key: string; title: string; at: string; outcome: string; outcomeLabel: string }>;
  };
  path: { sessions: number; signalsAvailable: number; signalInspected: number; verifiedIndependently: number; verifiedInBand: number; knowingDoingGap: number };
}

const names = (e: ContextEntryDto) => e.contexts.map((c) => c.name.toLowerCase()).join(" + ");

export function PressureCard({ behavior }: { behavior: BehaviorDto }) {
  const p = behavior.pressure;
  const rows = p.single.filter((e) => e.pattern !== "insufficient_evidence");
  return (
    <Card
      title="Under pressure"
      subtitle={`How your decisions change when a situation adds pressure, compared with your own other decisions (last ${p.lookbackDays} days). A practice pattern, not a judgment about you.`}
    >
      {p.baseline.decisions === 0 ? (
        <p className="small muted">This appears once you've made a few decisions.</p>
      ) : (
        <div className="stack">
          {p.weaknesses.length > 0 ? (
            <div className="callout">
              {p.weaknesses.slice(0, 2).map((w) => (
                <p key={w.contexts.map((c) => c.id).join("+")} style={{ margin: 0 }}>
                  <strong>Harder when {names(w)} {w.contexts.length > 1 ? "combine" : "is present"}:</strong> {w.unsafe} of {w.decisions} decisions were risky, compared with{" "}
                  {pct(w.comparison.unsafeRate)} of your other decisions.
                </p>
              ))}
            </div>
          ) : (
            <p className="small secondary">No pressure stands out yet as clearly harder for you than your other decisions.</p>
          )}
          {rows.length > 0 && (
            <div className="table-wrap" tabIndex={0} role="region" aria-label="Pressure comparison table">
              <table className="data">
                <caption className="sr-only">Risky decisions with and without each pressure</caption>
                <thead>
                  <tr>
                    <th>Pressure</th>
                    <th className="num">Risky with it</th>
                    <th className="num">Without it</th>
                    <th className="num">Difference</th>
                    <th>Evidence</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((e) => (
                    <tr key={e.contexts[0]!.id}>
                      <td>{e.contexts[0]!.name}</td>
                      <td className="num">
                        {pct(e.unsafeRate)} <span className="xsmall muted">of {e.decisions}</span>
                      </td>
                      <td className="num">{pct(e.comparison.unsafeRate)}</td>
                      <td className="num">
                        <SignedGap gap={e.gap} />
                      </td>
                      <td>
                        <EvidenceBadge evidence={e.evidence} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="xsmall muted">Pressures with fewer than three decisions, or nothing to compare against, are left out rather than guessed.</p>
        </div>
      )}
    </Card>
  );
}

export function RecoveryCard({ behavior }: { behavior: BehaviorDto }) {
  const r = behavior.recovery;
  return (
    <Card
      title="After a mistake"
      subtitle="Everyone makes risky choices sometimes. What matters most is what happens next: noticing, stopping, and telling someone quickly."
      actions={<EvidenceBadge evidence={r.evidence} />}
    >
      {r.opportunities === 0 ? (
        <p className="small muted">
          {r.mistakes > 0
            ? "Your risky choices so far ended the scenario straight away, so there was no chance yet to show what you'd do next."
            : "No risky choices yet with a chance to recover afterwards."}
        </p>
      ) : (
        <div className="stack">
          <Chain
            label="What happened after a risky choice"
            steps={[
              { label: "Chances to recover", value: r.opportunities },
              { label: "Noticed straight away", value: `${r.detected} of ${r.opportunities}`, tone: r.detected === r.opportunities ? "good" : "neutral" },
              { label: "Stopped further risk", value: `${r.stopped} of ${r.opportunities}`, tone: r.stopped === r.opportunities ? "good" : "neutral" },
              { label: "Reported it", value: `${r.reported} of ${r.opportunities}`, tone: r.reported === r.opportunities ? "good" : "warning" },
            ]}
          />
          {r.concealed > 0 && (
            <p className="small">
              {r.concealed === 1 ? "Once" : `${r.concealed} times`} a possible incident was kept quiet. Reporting early, even about your own mistake, is always welcome and is what limits the
              damage.
            </p>
          )}
          <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
            {r.recent.map((s) => (
              <li key={`${s.key}-${s.at}`}>
                {s.title} <span className="muted">· {date(s.at)}</span> — {s.outcomeLabel}
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}

export function DecisionHabitsCard({ behavior }: { behavior: BehaviorDto }) {
  const p = behavior.path;
  return (
    <Card title="How you decide" subtitle="Habits across your completed scenarios.">
      {p.sessions === 0 ? (
        <p className="small muted">No completed scenarios yet.</p>
      ) : (
        <ul className="stack tight small" style={{ margin: 0, paddingLeft: 18 }}>
          <li>
            Checked a warning sign (sender, link, attachment…) before the first decision in <strong>{p.signalInspected}</strong> of {p.signalsAvailable} scenarios where one could be
            checked.
          </li>
          <li>
            Confirmed a request through a channel you looked up yourself in <strong>{p.verifiedIndependently}</strong> of {p.sessions} scenarios
            {p.verifiedInBand > 0 ? `; in ${p.verifiedInBand} you asked the message itself, which an attacker can answer` : ""}.
          </li>
          {p.knowingDoingGap > 0 && (
            <li>
              In <strong>{p.knowingDoingGap}</strong> scenario{p.knowingDoingGap === 1 ? "" : "s"} you spotted a warning sign and still took the risky option. That can mean the pressure of the
              moment won out, rather than a gap in knowledge — pausing before acting is the habit to practise.
            </li>
          )}
        </ul>
      )}
    </Card>
  );
}

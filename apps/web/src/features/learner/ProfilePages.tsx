import { useMutation, useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { get, post } from "../../api/client";
import { BarList, LevelHistory } from "../../components/charts";
import { Card, ChallengeDots, Empty, ErrorNotice, LevelMeter, Loading, OutcomeBadge, PageHeader, TrendBadge, type Level } from "../../components/ui";
import { date, relativeDays, titleCase } from "../../lib/format";

interface ProfileDto {
  asOf: string;
  skills: Array<{
    id: string;
    name: string;
    category: string;
    safeBehavior: string;
    level: Level;
    trend: string;
    confidence: string;
    evidenceCount: number;
    lastAssessedAt: string | null;
    stale: boolean;
    explanation: string;
    history: Array<{ level: string; at: string }>;
  }>;
  categories: string[];
  cuePatterns: Array<{ cue: string; name: string; decisions: number; unsafe: number }>;
  domains: Array<{ domain: string; name: string; decisions: number; safe: number; unsafe: number }>;
}

export function ProfilePage() {
  const profile = useQuery({ queryKey: ["profile"], queryFn: () => get<ProfileDto>("/learner/profile") });
  const [expanded, setExpanded] = useState<string | null>(null);
  if (profile.isLoading) return <Loading />;
  if (profile.error) return <ErrorNotice error={profile.error} />;
  const p = profile.data!;
  const assessed = p.skills.filter((s) => s.evidenceCount > 0);
  const patterns = p.cuePatterns.filter((c) => c.decisions >= 2);

  return (
    <>
      <PageHeader
        eyebrow="My skills"
        title="Security awareness profile"
        description="A picture of your security habits, built from the decisions you've made in practice scenarios. It changes as you practice — there is no single score."
      />
      <div className="grid four">
        <Card>
          <div className="stat">
            <span className="label">Skills with evidence</span>
            <span className="value">
              {assessed.length}
              <span className="small muted"> / {p.skills.length}</span>
            </span>
          </div>
        </Card>
        <Card>
          <div className="stat">
            <span className="label">Strong or proficient</span>
            <span className="value">{assessed.filter((s) => s.level === "strong" || s.level === "proficient").length}</span>
          </div>
        </Card>
        <Card>
          <div className="stat">
            <span className="label">Improving</span>
            <span className="value">{assessed.filter((s) => s.trend === "improving").length}</span>
          </div>
        </Card>
        <Card>
          <div className="stat">
            <span className="label">Due for a refresh</span>
            <span className="value">{assessed.filter((s) => s.stale).length}</span>
            <span className="xsmall muted">Not practiced in 90+ days</span>
          </div>
        </Card>
      </div>

      {p.categories.map((category) => (
        <Card key={category} title={titleCase(category)} className="flush">
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Skill</th>
                  <th>Level</th>
                  <th>Trend</th>
                  <th>History</th>
                  <th>Last practiced</th>
                </tr>
              </thead>
              <tbody>
                {p.skills
                  .filter((s) => s.category === category)
                  .map((s) => (
                    <FragmentRow key={s.id} skill={s} expanded={expanded === s.id} onToggle={() => setExpanded(expanded === s.id ? null : s.id)} />
                  ))}
              </tbody>
            </table>
          </div>
        </Card>
      ))}

      <div className="grid two">
        <Card title="Situations that were harder for you" subtitle="Share of your decisions that were risky when each kind of pressure was present. A practice pattern — not a judgment about you.">
          {patterns.length === 0 ? (
            <p className="small muted">Patterns appear once you've made a few decisions.</p>
          ) : (
            <BarList
              caption="Share of risky decisions by pressure present"
              items={[...patterns]
                .sort((a, b) => b.unsafe / b.decisions - a.unsafe / a.decisions)
                .map((c) => ({ id: c.cue, label: c.name, value: c.unsafe / c.decisions, note: `${c.unsafe} of ${c.decisions} decisions` }))}
            />
          )}
        </Card>
        <Card title="By topic" subtitle="Safe decisions across awareness topics">
          {p.domains.length === 0 ? (
            <p className="small muted">No decisions yet.</p>
          ) : (
            <BarList caption="Safe decision share by topic" items={p.domains.map((d) => ({ id: d.domain, label: d.name, value: d.safe / d.decisions, note: `${d.safe} of ${d.decisions}` }))} />
          )}
        </Card>
      </div>
      <p className="xsmall muted">
        Levels are estimated from recent decisions, with more weight on recent ones. Fewer than three observations shows as “not enough evidence yet”. Profile as of {date(p.asOf)}.
      </p>
    </>
  );
}

function FragmentRow({ skill, expanded, onToggle }: { skill: ProfileDto["skills"][number]; expanded: boolean; onToggle: () => void }) {
  return (
    <>
      <tr>
        <td>
          <button className="btn ghost small" style={{ padding: 0, fontWeight: 500, color: "var(--ink)" }} onClick={onToggle} aria-expanded={expanded}>
            {expanded ? "▾" : "▸"} {skill.name}
          </button>
        </td>
        <td>
          <LevelMeter level={skill.level} compact />
        </td>
        <td>
          <TrendBadge trend={skill.trend} />
        </td>
        <td>
          <LevelHistory points={skill.history} />
        </td>
        <td className="small secondary">
          {skill.lastAssessedAt ? relativeDays(skill.lastAssessedAt) : "—"}
          {skill.stale && <div className="xsmall muted">Due for a refresh</div>}
        </td>
      </tr>
      {expanded && (
        <tr>
          <td colSpan={5} style={{ background: "var(--surface-2)" }}>
            <div className="stack tight small">
              <span>
                <strong>Safe habit: </strong>
                {skill.safeBehavior}
              </span>
              <span>
                <strong>Why we think this: </strong>
                {skill.explanation}
              </span>
              <span className="xsmall muted">Confidence: {skill.confidence}</span>
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

interface HistoryDto {
  sessions: Array<{
    sessionId: string;
    key: string;
    version: number;
    title: string;
    domainName: string;
    status: string;
    origin: string;
    startedAt: string;
    completedAt: string | null;
    outcome: string | null;
    counts: { safe: number; partiallySafe: number; unsafe: number } | null;
  }>;
}

export function HistoryPage() {
  const history = useQuery({ queryKey: ["history"], queryFn: () => get<HistoryDto>("/learner/history") });
  if (history.isLoading) return <Loading />;
  if (history.error) return <ErrorNotice error={history.error} />;
  const sessions = history.data!.sessions;
  return (
    <>
      <PageHeader eyebrow="Practice" title="History" description="Every scenario you've started, with the exact version you played." />
      <Card className="flush">
        {sessions.length === 0 ? (
          <Empty>No scenarios yet.</Empty>
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Scenario</th>
                  <th>Topic</th>
                  <th>How it started</th>
                  <th>Date</th>
                  <th>Result</th>
                </tr>
              </thead>
              <tbody>
                {sessions.map((s) => (
                  <tr key={s.sessionId}>
                    <td>
                      {s.status === "completed" ? <Link to={`/practice/${s.sessionId}/debrief`}>{s.title}</Link> : s.status === "in_progress" ? <Link to={`/practice/${s.sessionId}`}>{s.title}</Link> : s.title}
                      <div className="xsmall muted mono">
                        {s.key} v{s.version}
                      </div>
                    </td>
                    <td className="small">{s.domainName}</td>
                    <td className="small secondary">{{ recommended: "Recommended", campaign: "Campaign", library: "Chosen from library", preview: "Preview" }[s.origin]}</td>
                    <td className="small">{date(s.startedAt)}</td>
                    <td>{s.status === "completed" ? <OutcomeBadge outcome={s.outcome} /> : <span className="badge">{s.status === "in_progress" ? "In progress" : "Not finished"}</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}

interface LibraryDto {
  scenarios: Array<{
    key: string;
    title: string;
    summary: string;
    domain: string;
    domainName: string;
    estimatedMinutes: number;
    challengeLevel: number;
    skills: Array<{ id: string; name: string }>;
    completions: number;
    lastCompletedAt: string | null;
  }>;
}

export function LibraryPage() {
  const navigate = useNavigate();
  const library = useQuery({ queryKey: ["library"], queryFn: () => get<LibraryDto>("/learner/library") });
  const [domain, setDomain] = useState("");
  const start = useMutation({ mutationFn: (key: string) => post<{ sessionId: string }>("/sessions", { scenarioKey: key }), onSuccess: (d) => navigate(`/practice/${d.sessionId}`) });
  const domains = useMemo(() => [...new Map((library.data?.scenarios ?? []).map((s) => [s.domain, s.domainName])).entries()], [library.data]);
  if (library.isLoading) return <Loading />;
  if (library.error) return <ErrorNotice error={library.error} />;
  const items = library.data!.scenarios.filter((s) => !domain || s.domain === domain);
  return (
    <>
      <PageHeader
        eyebrow="Practice"
        title="Scenario library"
        description="Practice any scenario on your own. Your home page recommendation is usually the most useful next step."
        actions={
          <select className="input" value={domain} onChange={(e) => setDomain(e.target.value)} aria-label="Filter by topic" style={{ minWidth: 200 }}>
            <option value="">All topics</option>
            {domains.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        }
      />
      {start.error ? <ErrorNotice error={start.error} /> : null}
      <div className="grid three">
        {items.map((s) => (
          <section key={s.key} className="card stack" style={{ gap: 10 }}>
            <div className="row between xsmall muted">
              <span>{s.domainName}</span>
              <span>~{s.estimatedMinutes} min</span>
            </div>
            <h2 style={{ fontSize: "1.05rem" }}>{s.title}</h2>
            <p className="small secondary" style={{ flex: 1 }}>
              {s.summary}
            </p>
            <ChallengeDots level={s.challengeLevel} />
            <div className="row between">
              <span className="xsmall muted">{s.completions > 0 ? `Completed ${s.completions}× · ${relativeDays(s.lastCompletedAt)}` : "Not tried yet"}</span>
              <button className="btn small" onClick={() => start.mutate(s.key)} disabled={start.isPending}>
                Start
              </button>
            </div>
          </section>
        ))}
      </div>
      <p className="xsmall muted">Skill levels only use decisions, not how often you practice.</p>
    </>
  );
}

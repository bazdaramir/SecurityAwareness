import {
  buildPublicView,
  challengeLevel,
  DIFFICULTY_DIMENSIONS,
  DIFFICULTY_LABELS,
  execute,
  indexTaxonomy,
  initialState,
  parseScenarioDefinition,
  validateScenario,
  type DifficultyProfile,
  type SessionState,
  type Taxonomy,
  type ValidationIssue,
} from "@awareness/domain";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useAuth } from "../../api/auth";
import { get, post, put } from "../../api/client";
import { Card, ChallengeDots, Empty, ErrorNotice, Loading, PageHeader } from "../../components/ui";
import { dateTime, titleCase } from "../../lib/format";
import { useTaxonomy } from "../../lib/taxonomy";
import { ScenarioPlayer, type PlayerCommand } from "../player/ScenarioPlayer";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Doc = any;

interface ScenarioListDto {
  scenarios: Array<{ id: string; key: string; title: string; domain: string; versions: Array<{ id: string; version: number; status: string; title: string; updatedAt: string; challengeLevel: number; author: string | null }> }>;
}

const STATUS_BADGE: Record<string, string> = { draft: "", in_review: "warning", approved: "accent", published: "good", retired: "" };

export function StudioListPage() {
  const { can } = useAuth();
  const navigate = useNavigate();
  const list = useQuery({ queryKey: ["studio"], queryFn: () => get<ScenarioListDto>("/authoring/scenarios") });
  const [key, setKey] = useState("");
  const create = useMutation({
    mutationFn: () => post<{ scenarioId: string }>("/authoring/scenarios", { definition: templateScenario(key) }),
    onSuccess: (d) => navigate(`/studio/${d.scenarioId}`),
  });
  if (list.isLoading) return <Loading />;
  if (list.error) return <ErrorNotice error={list.error} />;
  return (
    <>
      <PageHeader
        eyebrow="Content"
        title="Scenario studio"
        description="Scenarios are structured data run by one shared engine. Every change becomes a new version: draft → review → approved → published → retired."
      />
      {can("authoring:edit") && (
        <form
          className="card row"
          onSubmit={(e) => {
            e.preventDefault();
            create.mutate();
          }}
        >
          <label className="field" style={{ flex: "0 1 220px" }}>
            New scenario key
            <input className="input mono" placeholder="PHISH-010" pattern="[A-Z]{2,6}-[0-9]{3}" required value={key} onChange={(e) => setKey(e.target.value.toUpperCase())} />
          </label>
          <button className="btn primary" type="submit" disabled={create.isPending} style={{ alignSelf: "flex-end" }}>
            Create from template
          </button>
          {create.error ? <ErrorNotice error={create.error} /> : null}
        </form>
      )}
      <Card className="flush">
        {list.data!.scenarios.length === 0 ? (
          <Empty>No scenarios.</Empty>
        ) : (
          <table className="data">
            <thead>
              <tr>
                <th>Scenario</th>
                <th>Topic</th>
                <th>Versions</th>
                <th>Last change</th>
              </tr>
            </thead>
            <tbody>
              {list.data!.scenarios.map((s) => (
                <tr key={s.id}>
                  <td>
                    <Link to={`/studio/${s.id}`}>{s.versions[0]?.title ?? s.title}</Link>
                    <div className="xsmall muted mono">{s.key}</div>
                  </td>
                  <td className="small">{titleCase(s.domain)}</td>
                  <td>
                    <div className="row" style={{ gap: 4 }}>
                      {s.versions.map((v) => (
                        <span key={v.id} className={`badge ${STATUS_BADGE[v.status]}`}>
                          v{v.version} {titleCase(v.status)}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td className="small">
                    {dateTime(s.versions[0]?.updatedAt)}
                    <div className="xsmall muted">{s.versions[0]?.author ?? "Content library"}</div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </>
  );
}

interface VersionDto {
  id: string;
  version: number;
  status: string;
  definition: Doc;
  createdById: string | null;
  author: string | null;
  reviewer: string | null;
  reviewNotes: string | null;
  sessions: number;
  validation: { valid: boolean; errors: ValidationIssue[]; warnings: ValidationIssue[] };
  log: Array<{ from_status: string | null; to_status: string; note: string | null; occurred_at: string; actor: string | null }>;
}

export function StudioEditorPage() {
  const { scenarioId } = useParams();
  const { can, me } = useAuth();
  const queryClient = useQueryClient();
  const taxonomy = useTaxonomy();
  const detail = useQuery({ queryKey: ["studio", scenarioId], queryFn: () => get<{ scenario: { id: string; key: string }; versions: VersionDto[] }>(`/authoring/scenarios/${scenarioId}`) });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const version = detail.data?.versions.find((v) => v.id === selectedId) ?? detail.data?.versions[0];
  const [doc, setDoc] = useState<Doc | null>(null);
  const [tab, setTab] = useState<"overview" | "nodes" | "json" | "preview">("overview");
  const [note, setNote] = useState("");
  const editable = version?.status === "draft" && can("authoring:edit");

  useEffect(() => {
    if (version) setDoc(structuredClone(version.definition));
  }, [version?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const validation = useMemo(() => {
    if (!doc || !taxonomy.data) return null;
    return validateScenario(doc, { taxonomy: indexTaxonomy(taxonomy.data), maxAbsDelta: 3 });
  }, [doc, taxonomy.data]);

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["studio"] });
  const save = useMutation({ mutationFn: () => put(`/authoring/versions/${version!.id}`, { definition: doc }), onSuccess: refresh });
  const transition = useMutation({
    mutationFn: (to: string) => post(`/authoring/versions/${version!.id}/transition`, { to, note: note || undefined }),
    onSuccess: () => {
      setNote("");
      void refresh();
    },
  });
  const newDraft = useMutation({
    mutationFn: () => post<{ versionId: string }>(`/authoring/scenarios/${scenarioId}/drafts`),
    onSuccess: (d) => {
      setSelectedId(d.versionId);
      void refresh();
    },
  });

  if (detail.isLoading || !doc || !version) return <Loading />;
  if (detail.error) return <ErrorNotice error={detail.error} />;
  const dirty = JSON.stringify(doc) !== JSON.stringify(version.definition);
  const hasOpenVersion = detail.data!.versions.some((v) => ["draft", "in_review", "approved"].includes(v.status));

  return (
    <>
      <PageHeader
        eyebrow={`${detail.data!.scenario.key} · version ${version.version}`}
        title={doc.title || "Untitled scenario"}
        description={
          <span className="row">
            <span className={`badge ${STATUS_BADGE[version.status]}`}>{titleCase(version.status)}</span>
            {version.sessions > 0 && <span className="small muted">{version.sessions} sessions recorded on this version</span>}
            {!editable && <span className="small muted">Read-only — only drafts can be edited.</span>}
          </span>
        }
        actions={
          <select className="input" value={version.id} onChange={(e) => setSelectedId(e.target.value)} aria-label="Version">
            {detail.data!.versions.map((v) => (
              <option key={v.id} value={v.id}>
                v{v.version} — {titleCase(v.status)}
              </option>
            ))}
          </select>
        }
      />

      <div className="grid sidebar-right">
        <div className="stack" style={{ gap: 14 }}>
          <div className="tabs" role="tablist">
            {(["overview", "nodes", "json", "preview"] as const).map((t) => (
              <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? "active" : ""} onClick={() => setTab(t)}>
                {{ overview: "Overview", nodes: "Steps & decisions", json: "JSON", preview: "Preview" }[t]}
              </button>
            ))}
          </div>
          {tab === "overview" && taxonomy.data && <OverviewEditor doc={doc} setDoc={setDoc} taxonomy={taxonomy.data} readOnly={!editable} />}
          {tab === "nodes" && taxonomy.data && <NodesEditor doc={doc} setDoc={setDoc} taxonomy={taxonomy.data} readOnly={!editable} />}
          {tab === "json" && <JsonEditor doc={doc} setDoc={setDoc} readOnly={!editable} />}
          {tab === "preview" && <Preview doc={doc} taxonomy={taxonomy.data} />}
        </div>

        <aside className="stack" style={{ gap: 14 }}>
          <Card title="Validation">
            {!validation ? (
              <Loading />
            ) : (
              <div className="stack tight">
                {validation.valid ? <span className="badge good">✓ No errors</span> : <span className="badge critical">✕ {validation.errors.length} error(s)</span>}
                {validation.warnings.length > 0 && <span className="badge warning">⚑ {validation.warnings.length} warning(s)</span>}
                <IssueList issues={[...validation.errors, ...validation.warnings]} />
                {validation.definition && (
                  <div className="row xsmall muted" style={{ marginTop: 6 }}>
                    <ChallengeDots level={challengeLevel(validation.definition.difficulty)} />
                  </div>
                )}
              </div>
            )}
          </Card>

          <Card title="Lifecycle">
            <div className="stack">
              {(save.error || transition.error || newDraft.error) && <ErrorNotice error={save.error ?? transition.error ?? newDraft.error} />}
              {editable && (
                <button className="btn primary" disabled={!dirty || save.isPending} onClick={() => save.mutate()}>
                  {save.isPending ? "Saving…" : dirty ? "Save draft" : "Saved"}
                </button>
              )}
              {(version.status === "in_review" || version.status === "approved") && (
                <label className="field">
                  Review note
                  <textarea className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Required when returning to draft" />
                </label>
              )}
              <div className="row">
                {version.status === "draft" && can("authoring:edit") && (
                  <button className="btn" disabled={dirty || !validation?.valid || transition.isPending} onClick={() => transition.mutate("in_review")} title={dirty ? "Save first" : undefined}>
                    Submit for review
                  </button>
                )}
                {version.status === "in_review" && can("authoring:review") && (
                  <>
                    <button className="btn" disabled={version.createdById === me?.user.id} title={version.createdById === me?.user.id ? "You can't approve your own version" : undefined} onClick={() => transition.mutate("approved")}>
                      Approve
                    </button>
                    <button className="btn ghost" onClick={() => transition.mutate("draft")}>
                      Return to draft
                    </button>
                  </>
                )}
                {version.status === "approved" && can("authoring:publish") && (
                  <>
                    <button className="btn primary" onClick={() => transition.mutate("published")}>
                      Publish
                    </button>
                    <button className="btn ghost" onClick={() => transition.mutate("draft")}>
                      Return to draft
                    </button>
                  </>
                )}
                {version.status === "published" && can("authoring:publish") && (
                  <button className="btn danger" onClick={() => window.confirm("Retire this scenario? It will no longer be recommended.") && transition.mutate("retired")}>
                    Retire
                  </button>
                )}
                {!hasOpenVersion && can("authoring:edit") && (
                  <button className="btn" onClick={() => newDraft.mutate()}>
                    Create new version
                  </button>
                )}
              </div>
              {version.status === "in_review" && (
                <div className="callout xsmall">
                  Review checklist: realistic and non-trick · fictional organizations and brands only · feedback teaches an actionable behavior · no punitive language · skill effects match the decision.
                </div>
              )}
              {version.reviewNotes && (
                <p className="small">
                  <strong>Review notes:</strong> {version.reviewNotes}
                </p>
              )}
              <div className="divider" />
              <ol className="stack tight xsmall" style={{ margin: 0, paddingLeft: 16 }}>
                {version.log.map((l, i) => (
                  <li key={i}>
                    {l.from_status ? `${titleCase(l.from_status)} → ` : ""}
                    <strong>{titleCase(l.to_status)}</strong> · {l.actor ?? "system"} · {dateTime(l.occurred_at)}
                    {l.note && <div className="muted">{l.note}</div>}
                  </li>
                ))}
              </ol>
            </div>
          </Card>
        </aside>
      </div>
    </>
  );
}

function IssueList({ issues }: { issues: ValidationIssue[] }) {
  if (issues.length === 0) return null;
  return (
    <ul className="stack tight" style={{ margin: 0, paddingLeft: 0, listStyle: "none", maxHeight: 320, overflowY: "auto" }}>
      {issues.map((i, n) => (
        <li key={n} className="xsmall" style={{ borderLeft: `3px solid ${i.severity === "error" ? "var(--critical)" : "var(--warning)"}`, paddingLeft: 8 }}>
          {i.message}
          {i.path && <div className="mono muted">{i.path}</div>}
        </li>
      ))}
    </ul>
  );
}

// ---------------------------------------------------------------- editors

function useUpdater(setDoc: (updater: (d: Doc) => Doc) => void) {
  return (mutate: (draft: Doc) => void) =>
    setDoc((d: Doc) => {
      const next = structuredClone(d);
      mutate(next);
      return next;
    });
}

function MultiSelect({ options, value, onChange, disabled }: { options: Array<{ id: string; name: string }>; value: string[]; onChange: (v: string[]) => void; disabled: boolean }) {
  return (
    <div className="row" style={{ gap: 6 }}>
      {options.map((o) => (
        <label key={o.id} className="chip" style={{ gap: 6, cursor: disabled ? "default" : "pointer", background: value.includes(o.id) ? "var(--accent-soft)" : undefined }}>
          <input type="checkbox" disabled={disabled} checked={value.includes(o.id)} onChange={() => onChange(value.includes(o.id) ? value.filter((v) => v !== o.id) : [...value, o.id])} />
          {o.name}
        </label>
      ))}
    </div>
  );
}

function OverviewEditor({ doc, setDoc, taxonomy, readOnly }: { doc: Doc; setDoc: (u: (d: Doc) => Doc) => void; taxonomy: Taxonomy; readOnly: boolean }) {
  const update = useUpdater(setDoc);
  const difficulty = doc.difficulty as DifficultyProfile;
  return (
    <div className="stack" style={{ gap: 14 }}>
      <Card title="Basics">
        <fieldset disabled={readOnly} className="grid two" style={{ border: "none", padding: 0, margin: 0 }}>
          <label className="field">
            Title
            <input className="input" value={doc.title} onChange={(e) => update((d) => (d.title = e.target.value))} />
          </label>
          <label className="field">
            Topic
            <select className="input" value={doc.domain} onChange={(e) => update((d) => (d.domain = e.target.value))}>
              {taxonomy.domains.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </label>
          <label className="field" style={{ gridColumn: "1 / -1" }}>
            Summary
            <input className="input" value={doc.summary} onChange={(e) => update((d) => (d.summary = e.target.value))} />
          </label>
          <label className="field">
            Learner role (optional)
            <input className="input" value={doc.context?.role ?? ""} onChange={(e) => update((d) => (d.context.role = e.target.value || undefined))} />
          </label>
          <label className="field">
            Estimated minutes
            <input className="input" type="number" min={1} max={30} value={doc.estimatedMinutes} onChange={(e) => update((d) => (d.estimatedMinutes = Number(e.target.value)))} />
          </label>
          <label className="field" style={{ gridColumn: "1 / -1" }}>
            Setting
            <textarea className="input" value={doc.context?.setting ?? ""} onChange={(e) => update((d) => (d.context.setting = e.target.value))} />
          </label>
        </fieldset>
      </Card>
      <Card title="Audience, skills and pressure cues">
        <div className="stack">
          <div className="stack tight">
            <span className="small secondary">Audience</span>
            <MultiSelect disabled={readOnly} options={taxonomy.audienceSegments} value={doc.audience} onChange={(v) => update((d) => (d.audience = v))} />
          </div>
          <div className="stack tight">
            <span className="small secondary">Target skills</span>
            <MultiSelect disabled={readOnly} options={taxonomy.skills} value={doc.targetSkills} onChange={(v) => update((d) => (d.targetSkills = v))} />
          </div>
          <div className="stack tight">
            <span className="small secondary">Pressure cues (analytical tags)</span>
            <MultiSelect disabled={readOnly} options={taxonomy.cues} value={doc.cues ?? []} onChange={(v) => update((d) => (d.cues = v))} />
          </div>
        </div>
      </Card>
      <Card title="Difficulty profile" subtitle="Multidimensional — the challenge level is derived, not chosen.">
        <div className="grid two">
          {DIFFICULTY_DIMENSIONS.map((dim) => (
            <label key={dim} className="field">
              {DIFFICULTY_LABELS[dim]}: <strong>{difficulty[dim]}</strong>
              <input type="range" min={1} max={5} disabled={readOnly} value={difficulty[dim]} onChange={(e) => update((d) => (d.difficulty[dim] = Number(e.target.value)))} />
            </label>
          ))}
        </div>
        <div style={{ marginTop: 10 }}>
          <ChallengeDots level={challengeLevel(difficulty)} />
        </div>
      </Card>
      <Card title="Learning objectives" actions={!readOnly && <button className="btn small" onClick={() => update((d) => d.learningObjectives.push({ id: `objective-${d.learningObjectives.length + 1}`, goal: "", objective: "", expectedOutcome: "" }))}>Add</button>}>
        <div className="stack">
          {doc.learningObjectives.map((o: Doc, i: number) => (
            <fieldset key={i} disabled={readOnly} className="grid three" style={{ border: "none", padding: 0, margin: 0 }}>
              <label className="field">
                Goal
                <textarea className="input" value={o.goal} onChange={(e) => update((d) => (d.learningObjectives[i].goal = e.target.value))} />
              </label>
              <label className="field">
                Objective
                <textarea className="input" value={o.objective} onChange={(e) => update((d) => (d.learningObjectives[i].objective = e.target.value))} />
              </label>
              <label className="field">
                Expected outcome
                <textarea className="input" value={o.expectedOutcome} onChange={(e) => update((d) => (d.learningObjectives[i].expectedOutcome = e.target.value))} />
              </label>
            </fieldset>
          ))}
        </div>
      </Card>
    </div>
  );
}

const CLASSIFICATIONS = ["safe", "partially_safe", "unsafe", "neutral"];

function NodesEditor({ doc, setDoc, taxonomy, readOnly }: { doc: Doc; setDoc: (u: (d: Doc) => Doc) => void; taxonomy: Taxonomy; readOnly: boolean }) {
  const update = useUpdater(setDoc);
  const nodeIds: string[] = doc.nodes.map((n: Doc) => n.id);
  const [open, setOpen] = useState<string | null>(doc.entryNodeId);

  return (
    <div className="stack" style={{ gap: 12 }}>
      <div className="row between">
        <label className="field" style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          Starts at
          <select className="input" disabled={readOnly} value={doc.entryNodeId} onChange={(e) => update((d) => (d.entryNodeId = e.target.value))} style={{ width: "auto" }}>
            {nodeIds.map((id) => (
              <option key={id}>{id}</option>
            ))}
          </select>
        </label>
        {!readOnly && (
          <div className="row">
            <button className="btn small" onClick={() => update((d) => d.nodes.push(newDecisionNode(d.nodes.length + 1)))}>
              Add step
            </button>
            <button className="btn small" onClick={() => update((d) => d.nodes.push({ id: `end-${d.nodes.length + 1}`, kind: "end", outcome: "secure", title: "Outcome", summary: "Describe the outcome." }))}>
              Add ending
            </button>
          </div>
        )}
      </div>
      {doc.nodes.map((node: Doc, ni: number) => (
        <section key={ni} className="card" style={{ padding: 0 }}>
          <button className="btn ghost" style={{ width: "100%", justifyContent: "space-between", padding: "12px 16px" }} onClick={() => setOpen(open === node.id ? null : node.id)} aria-expanded={open === node.id}>
            <span className="row">
              <span className="mono small">{node.id}</span>
              <span className="badge">{node.kind === "end" ? `Ending · ${node.outcome}` : `${node.artifact?.type ?? "step"} · ${node.options?.length ?? 0} options`}</span>
            </span>
            <span className="small muted">{node.kind === "end" ? node.title : node.prompt}</span>
          </button>
          {open === node.id && (
            <fieldset disabled={readOnly} className="stack" style={{ border: "none", margin: 0, padding: "0 16px 16px" }}>
              <label className="field">
                Step id
                <input className="input mono" value={node.id} onChange={(e) => update((d) => (d.nodes[ni].id = e.target.value))} />
              </label>
              {node.kind === "end" ? (
                <div className="grid two">
                  <label className="field">
                    Outcome
                    <select className="input" value={node.outcome} onChange={(e) => update((d) => (d.nodes[ni].outcome = e.target.value))}>
                      {["secure", "contained", "compromised", "neutral"].map((o) => (
                        <option key={o}>{o}</option>
                      ))}
                    </select>
                  </label>
                  <label className="field">
                    Title
                    <input className="input" value={node.title} onChange={(e) => update((d) => (d.nodes[ni].title = e.target.value))} />
                  </label>
                  <label className="field" style={{ gridColumn: "1 / -1" }}>
                    Summary
                    <textarea className="input" value={node.summary} onChange={(e) => update((d) => (d.nodes[ni].summary = e.target.value))} />
                  </label>
                </div>
              ) : (
                <>
                  <label className="field">
                    Prompt
                    <input className="input" value={node.prompt} onChange={(e) => update((d) => (d.nodes[ni].prompt = e.target.value))} />
                  </label>
                  <div className="stack tight">
                    <span className="small secondary">Cues present at this step</span>
                    <MultiSelect disabled={readOnly} options={taxonomy.cues.filter((c) => (doc.cues ?? []).includes(c.id))} value={node.cues ?? []} onChange={(v) => update((d) => (d.nodes[ni].cues = v))} />
                  </div>
                  <JsonField label="What the learner sees (artifact JSON)" value={node.artifact} readOnly={readOnly} onChange={(v) => update((d) => (d.nodes[ni].artifact = v))} rows={10} />
                  <JsonField label="Things the learner can check (inspectables JSON)" value={node.inspectables ?? []} readOnly={readOnly} onChange={(v) => update((d) => (d.nodes[ni].inspectables = v))} rows={6} />
                  <h3 className="small">Options</h3>
                  {node.options.map((option: Doc, oi: number) => (
                    <div key={oi} className="card stack" style={{ background: "var(--surface-2)", boxShadow: "none" }}>
                      <div className="grid three">
                        <label className="field" style={{ gridColumn: "span 2" }}>
                          Label
                          <input className="input" value={option.label} onChange={(e) => update((d) => (d.nodes[ni].options[oi].label = e.target.value))} />
                        </label>
                        <label className="field">
                          Classification
                          <select className="input" value={option.classification} onChange={(e) => update((d) => (d.nodes[ni].options[oi].classification = e.target.value))}>
                            {CLASSIFICATIONS.map((c) => (
                              <option key={c}>{c}</option>
                            ))}
                          </select>
                        </label>
                        <label className="field">
                          Option id
                          <input className="input mono" value={option.id} onChange={(e) => update((d) => (d.nodes[ni].options[oi].id = e.target.value))} />
                        </label>
                        <label className="field">
                          Leads to
                          {typeof option.next === "string" ? (
                            <select className="input" value={option.next} onChange={(e) => update((d) => (d.nodes[ni].options[oi].next = e.target.value))}>
                              {nodeIds.map((id) => (
                                <option key={id}>{id}</option>
                              ))}
                            </select>
                          ) : (
                            <span className="xsmall muted">Conditional branches — edit in JSON</span>
                          )}
                        </label>
                        <label className="field">
                          Score delta
                          <input className="input" type="number" value={option.scoreDelta ?? 0} onChange={(e) => update((d) => (d.nodes[ni].options[oi].scoreDelta = Number(e.target.value)))} />
                        </label>
                      </div>
                      <div className="stack tight">
                        <span className="small secondary">Observable behaviors</span>
                        <MultiSelect disabled={readOnly} options={taxonomy.behaviors} value={option.behaviors ?? []} onChange={(v) => update((d) => (d.nodes[ni].options[oi].behaviors = v))} />
                      </div>
                      <div className="stack tight">
                        <span className="small secondary">Skill effects (−3 … +3)</span>
                        <div className="row">
                          {(doc.targetSkills as string[]).map((skill) => {
                            const effect = (option.skillEffects ?? []).find((e: Doc) => e.skill === skill);
                            return (
                              <label key={skill} className="chip" style={{ gap: 6 }}>
                                {taxonomy.skills.find((s) => s.id === skill)?.name ?? skill}
                                <input
                                  type="number"
                                  min={-3}
                                  max={3}
                                  style={{ width: 48 }}
                                  value={effect?.delta ?? 0}
                                  onChange={(e) =>
                                    update((d) => {
                                      const o = d.nodes[ni].options[oi];
                                      const delta = Number(e.target.value);
                                      o.skillEffects = (o.skillEffects ?? []).filter((x: Doc) => x.skill !== skill);
                                      if (delta !== 0) o.skillEffects.push({ skill, delta });
                                    })
                                  }
                                />
                              </label>
                            );
                          })}
                        </div>
                      </div>
                      {option.classification !== "neutral" && (
                        <div className="grid two">
                          {(["whatHappened", "why", "nextTime"] as const).map((field) => (
                            <label key={field} className="field">
                              {{ whatHappened: "Feedback: what happened", why: "Feedback: why it matters", nextTime: "Feedback: next time" }[field]}
                              <textarea
                                className="input"
                                value={option.feedback?.[field] ?? ""}
                                onChange={(e) =>
                                  update((d) => {
                                    const o = d.nodes[ni].options[oi];
                                    o.feedback = { whatHappened: "", why: "", nextTime: "", signals: [], reinforcedSkills: [], ...(o.feedback ?? {}), [field]: e.target.value };
                                  })
                                }
                              />
                            </label>
                          ))}
                          <label className="field">
                            Signals present (one per line)
                            <textarea
                              className="input"
                              value={(option.feedback?.signals ?? []).join("\n")}
                              onChange={(e) =>
                                update((d) => {
                                  const o = d.nodes[ni].options[oi];
                                  o.feedback = { whatHappened: "", why: "", nextTime: "", reinforcedSkills: [], ...(o.feedback ?? {}), signals: e.target.value.split("\n").filter(Boolean) };
                                })
                              }
                            />
                          </label>
                        </div>
                      )}
                      {!readOnly && (
                        <button className="btn ghost small danger" style={{ alignSelf: "flex-start" }} onClick={() => update((d) => d.nodes[ni].options.splice(oi, 1))}>
                          Remove option
                        </button>
                      )}
                    </div>
                  ))}
                  {!readOnly && (
                    <button
                      className="btn small"
                      style={{ alignSelf: "flex-start" }}
                      onClick={() =>
                        update((d) =>
                          d.nodes[ni].options.push({
                            id: `option-${d.nodes[ni].options.length + 1}`,
                            label: "New option",
                            classification: "safe",
                            behaviors: [],
                            skillEffects: [],
                            next: nodeIds.find((id) => id !== node.id) ?? node.id,
                            feedback: { whatHappened: "", why: "", nextTime: "", signals: [], reinforcedSkills: [] },
                          }),
                        )
                      }
                    >
                      Add option
                    </button>
                  )}
                </>
              )}
              {!readOnly && node.id !== doc.entryNodeId && (
                <button className="btn ghost small danger" style={{ alignSelf: "flex-start" }} onClick={() => update((d) => d.nodes.splice(ni, 1))}>
                  Remove step
                </button>
              )}
            </fieldset>
          )}
        </section>
      ))}
    </div>
  );
}

function JsonField({ label, value, onChange, readOnly, rows }: { label: string; value: unknown; onChange: (v: unknown) => void; readOnly: boolean; rows: number }) {
  const [text, setText] = useState(JSON.stringify(value, null, 2));
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setText(JSON.stringify(value, null, 2)), [JSON.stringify(value)]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <label className="field">
      {label}
      <textarea
        className="input mono"
        rows={rows}
        readOnly={readOnly}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          try {
            onChange(JSON.parse(e.target.value));
            setError(null);
          } catch {
            setError("Not valid JSON yet");
          }
        }}
        style={{ fontSize: 12 }}
      />
      {error && <span className="xsmall" style={{ color: "var(--critical-ink)" }}>{error}</span>}
    </label>
  );
}

function JsonEditor({ doc, setDoc, readOnly }: { doc: Doc; setDoc: (u: (d: Doc) => Doc) => void; readOnly: boolean }) {
  return (
    <Card title="Scenario document" subtitle="The complete structured definition (schema version 1).">
      <JsonField label="JSON" value={doc} readOnly={readOnly} rows={32} onChange={(v) => setDoc(() => v)} />
    </Card>
  );
}

/** Runs the scenario with the same domain engine the server uses — nothing is recorded. */
function Preview({ doc, taxonomy }: { doc: Doc; taxonomy: Taxonomy | undefined }) {
  const parsed = useMemo(() => {
    try {
      return parseScenarioDefinition(doc);
    } catch {
      return null;
    }
  }, [doc]);
  const [state, setState] = useState<SessionState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const context = useMemo(() => (parsed && taxonomy ? { definition: parsed, behaviorSignals: new Map(taxonomy.behaviors.map((b) => [b.id, b.signal])) } : null), [parsed, taxonomy]);

  if (!parsed || !context) return <div className="callout critical">Fix the schema errors to preview this scenario.</div>;

  const run = (command: Parameters<typeof execute>[2]) => {
    try {
      setState(execute(context, state ?? initialState(), command, new Date()).state);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  if (!state) {
    return (
      <Card title="Preview" subtitle="Plays the current (unsaved) document with the real engine. No events are recorded.">
        <button className="btn primary" onClick={() => run({ type: "start", origin: "preview" })}>
          Start preview
        </button>
      </Card>
    );
  }
  return (
    <div className="stack">
      {error && <div className="callout critical">{error}</div>}
      <ScenarioPlayer
        view={buildPublicView(parsed, state)}
        busy={false}
        onCommand={(c: PlayerCommand) => run(c)}
        skillName={(id) => taxonomy?.skills.find((s) => s.id === id)?.name ?? id}
        endActions={
          <button className="btn" onClick={() => setState(null)}>
            Restart preview
          </button>
        }
      />
    </div>
  );
}

function newDecisionNode(n: number) {
  return {
    id: `step-${n}`,
    kind: "decision",
    artifact: { type: "narrative", title: "What happens next", text: ["Describe the situation."] },
    prompt: "What do you do?",
    cues: [],
    inspectables: [],
    options: [{ id: "continue", label: "Continue", classification: "neutral", behaviors: [], skillEffects: [], next: `step-${n}` }],
  };
}

function templateScenario(key: string) {
  return {
    schemaVersion: 1,
    key,
    title: "New scenario",
    summary: "One-sentence summary of the situation.",
    domain: "phishing",
    audience: ["all_users"],
    estimatedMinutes: 3,
    learningObjectives: [{ id: "objective-1", goal: "Describe the goal.", objective: "Describe the observable objective.", expectedOutcome: "Describe the expected safe behavior." }],
    targetSkills: ["phishing_recognition", "incident_reporting"],
    cues: ["urgency"],
    riskTags: [],
    difficulty: { cueSubtlety: 2, contextRealism: 2, ambiguity: 2, urgencyPressure: 2, authorityPressure: 1, socialPressure: 1, technicalComplexity: 1 },
    context: { setting: "Describe where the learner is and what they are doing." },
    entryNodeId: "message",
    nodes: [
      {
        id: "message",
        kind: "decision",
        artifact: {
          type: "email",
          from: { name: "Sender name", address: "sender@example-lookalike.com" },
          to: "you@halvorsenfreight.com",
          subject: "Subject line",
          receivedAt: "Mon 09:00",
          body: ["Message body."],
          links: [],
          attachments: [],
        },
        prompt: "What do you do?",
        cues: ["urgency"],
        inspectables: [{ id: "sender-check", kind: "sender", label: "Sender address", reveals: "What checking the sender reveals.", cues: [] }],
        options: [
          {
            id: "report",
            label: "Report the message",
            classification: "safe",
            behaviors: ["reported"],
            scoreDelta: 2,
            skillEffects: [{ skill: "incident_reporting", delta: 2 }, { skill: "phishing_recognition", delta: 1 }],
            next: "end-safe",
            feedback: { whatHappened: "What happened.", why: "Why it was safe.", signals: [], nextTime: "The habit to keep.", reinforcedSkills: ["incident_reporting"] },
          },
          {
            id: "act",
            label: "Do what the message asks",
            classification: "unsafe",
            behaviors: ["link_clicked"],
            scoreDelta: -2,
            skillEffects: [{ skill: "phishing_recognition", delta: -2 }],
            next: "end-unsafe",
            feedback: { whatHappened: "What happened.", why: "Why it was risky.", signals: [], nextTime: "What to do next time.", reinforcedSkills: ["phishing_recognition"] },
          },
        ],
      },
      { id: "end-safe", kind: "end", outcome: "secure", title: "Handled safely", summary: "Outcome summary." },
      { id: "end-unsafe", kind: "end", outcome: "compromised", title: "Compromised", summary: "Outcome summary." },
    ],
    remediation: { trainingModuleIds: [] },
  };
}

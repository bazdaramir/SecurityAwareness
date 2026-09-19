import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { get, patch, post } from "../../api/client";
import { useAuth } from "../../api/auth";
import { Card, Empty, ErrorNotice, LevelMeter, Loading, PageHeader, TrendBadge, type Level } from "../../components/ui";
import { date, dateTime, pct, titleCase } from "../../lib/format";

// ---------------------------------------------------------------- Campaigns

interface Campaign {
  id: string;
  name: string;
  description: string;
  status: "draft" | "active" | "closed";
  startsAt: string | null;
  endsAt: string | null;
  participants: number;
  completedParticipants: number;
  scenarios: string[];
}

export function CampaignsPage() {
  const queryClient = useQueryClient();
  const campaigns = useQuery({ queryKey: ["campaigns"], queryFn: () => get<{ campaigns: Campaign[] }>("/campaigns") });
  const meta = useQuery({ queryKey: ["admin-meta"], queryFn: () => get<{ departments: Array<{ id: string; name: string }> }>("/admin/meta") });
  const library = useQuery({
    queryKey: ["published-scenarios"],
    queryFn: async () => {
      const data = await get<{ scenarios: Array<{ key: string; title: string; versions: Array<{ status: string }> }> }>("/authoring/scenarios");
      return { scenarios: data.scenarios.filter((s) => s.versions.some((v) => v.status === "published")) };
    },
  });
  const [creating, setCreating] = useState(false);
  const status = useMutation({
    mutationFn: ({ id, to }: { id: string; to: "active" | "closed" }) => post(`/campaigns/${id}/status`, { status: to }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["campaigns"] }),
  });

  if (campaigns.isLoading) return <Loading />;
  if (campaigns.error) return <ErrorNotice error={campaigns.error} />;
  return (
    <>
      <PageHeader
        eyebrow="Program"
        title="Campaigns"
        description="Assign specific scenarios to groups for a period — for example after an incident or a new attack pattern. Adaptive recommendations continue alongside."
        actions={
          <button className="btn primary" onClick={() => setCreating((v) => !v)}>
            {creating ? "Cancel" : "New campaign"}
          </button>
        }
      />
      {creating && <CampaignForm departments={meta.data?.departments ?? []} scenarios={library.data?.scenarios ?? []} onDone={() => setCreating(false)} />}
      {status.error ? <ErrorNotice error={status.error} /> : null}
      <Card className="flush">
        {campaigns.data!.campaigns.length === 0 ? (
          <Empty>No campaigns yet.</Empty>
        ) : (
          <table className="data">
            <thead>
              <tr>
                <th>Campaign</th>
                <th>Scenarios</th>
                <th>Window</th>
                <th className="num">Participants</th>
                <th className="num">Completed all</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {campaigns.data!.campaigns.map((c) => (
                <tr key={c.id}>
                  <td>
                    <strong>{c.name}</strong>
                    <div className="xsmall muted">{c.description}</div>
                  </td>
                  <td className="mono xsmall">{c.scenarios.join(", ")}</td>
                  <td className="small">
                    {date(c.startsAt)} – {date(c.endsAt)}
                  </td>
                  <td className="num">{c.participants}</td>
                  <td className="num">{c.participants ? pct(c.completedParticipants / c.participants) : "—"}</td>
                  <td>
                    <span className={`badge ${c.status === "active" ? "accent" : ""}`}>{titleCase(c.status)}</span>
                  </td>
                  <td>
                    {c.status === "draft" && (
                      <button className="btn small" onClick={() => status.mutate({ id: c.id, to: "active" })}>
                        Activate
                      </button>
                    )}
                    {c.status === "active" && (
                      <button className="btn small" onClick={() => status.mutate({ id: c.id, to: "closed" })}>
                        Close
                      </button>
                    )}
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

function CampaignForm({ departments, scenarios, onDone }: { departments: Array<{ id: string; name: string }>; scenarios: Array<{ key: string; title: string }>; onDone: () => void }) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState({ name: "", description: "", startsAt: "", endsAt: "", scenarioKeys: [] as string[], departmentIds: [] as string[] });
  const create = useMutation({
    mutationFn: () =>
      post("/campaigns", {
        name: form.name,
        description: form.description,
        startsAt: form.startsAt ? new Date(form.startsAt).toISOString() : null,
        endsAt: form.endsAt ? new Date(form.endsAt).toISOString() : null,
        scenarioKeys: form.scenarioKeys,
        departmentIds: form.departmentIds,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["campaigns"] });
      onDone();
    },
  });
  const toggle = (list: "scenarioKeys" | "departmentIds", value: string) =>
    setForm((f) => ({ ...f, [list]: f[list].includes(value) ? f[list].filter((v) => v !== value) : [...f[list], value] }));
  return (
    <form
      className="card stack"
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        create.mutate();
      }}
    >
      <h2>New campaign</h2>
      {create.error ? <ErrorNotice error={create.error} /> : null}
      <div className="grid two">
        <label className="field">
          Name
          <input className="input" required minLength={3} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </label>
        <label className="field">
          Purpose
          <input className="input" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
        </label>
        <label className="field">
          Starts
          <input className="input" type="date" value={form.startsAt} onChange={(e) => setForm({ ...form, startsAt: e.target.value })} />
        </label>
        <label className="field">
          Ends
          <input className="input" type="date" value={form.endsAt} onChange={(e) => setForm({ ...form, endsAt: e.target.value })} />
        </label>
      </div>
      <fieldset className="stack tight" style={{ border: "none", padding: 0, margin: 0 }}>
        <legend className="small secondary" style={{ fontWeight: 500 }}>
          Scenarios
        </legend>
        <div className="row">
          {scenarios.map((s) => (
            <label key={s.key} className="chip" style={{ cursor: "pointer", gap: 6 }}>
              <input type="checkbox" checked={form.scenarioKeys.includes(s.key)} onChange={() => toggle("scenarioKeys", s.key)} /> {s.title}
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset className="stack tight" style={{ border: "none", padding: 0, margin: 0 }}>
        <legend className="small secondary" style={{ fontWeight: 500 }}>
          Departments (none selected = everyone)
        </legend>
        <div className="row">
          {departments.map((d) => (
            <label key={d.id} className="chip" style={{ cursor: "pointer", gap: 6 }}>
              <input type="checkbox" checked={form.departmentIds.includes(d.id)} onChange={() => toggle("departmentIds", d.id)} /> {d.name}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="row">
        <button className="btn primary" type="submit" disabled={create.isPending || form.scenarioKeys.length === 0}>
          Create as draft
        </button>
      </div>
    </form>
  );
}

// ---------------------------------------------------------------- People

interface UserRow {
  id: string;
  email: string;
  displayName: string;
  department: string | null;
  departmentId: string | null;
  jobRole: string;
  audienceSegments: string[];
  status: string;
  lastLoginAt: string | null;
  roles: string[];
  managerDepartmentIds: string[];
}

interface AdminMeta {
  roles: Array<{ id: string; description: string }>;
  audienceSegments: Array<{ id: string; name: string; description: string }>;
  departments: Array<{ id: string; name: string }>;
}

export function PeoplePage() {
  const { me } = useAuth();
  const queryClient = useQueryClient();
  const [q, setQ] = useState("");
  const users = useQuery({ queryKey: ["users", q], queryFn: () => get<{ users: UserRow[] }>("/admin/users", { q: q || undefined }) });
  const meta = useQuery({ queryKey: ["admin-meta"], queryFn: () => get<AdminMeta>("/admin/meta") });
  const [editing, setEditing] = useState<UserRow | "new" | null>(null);
  const [viewing, setViewing] = useState<UserRow | null>(null);

  if (users.isLoading || meta.isLoading) return <Loading />;
  if (users.error) return <ErrorNotice error={users.error} />;
  return (
    <>
      <PageHeader
        eyebrow="Program"
        title="People & roles"
        description="Accounts are created by administrators. Roles follow least privilege."
        actions={
          <>
            <input className="input" placeholder="Search name or email" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: 220 }} aria-label="Search" />
            <button className="btn primary" onClick={() => setEditing("new")}>
              Add person
            </button>
          </>
        }
      />
      {editing && (
        <UserForm
          meta={meta.data!}
          user={editing === "new" ? null : editing}
          selfId={me?.user.id ?? ""}
          onDone={() => {
            setEditing(null);
            void queryClient.invalidateQueries({ queryKey: ["users"] });
          }}
        />
      )}
      {viewing && <IndividualSkills user={viewing} onClose={() => setViewing(null)} />}
      <Card className="flush">
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>Name</th>
                <th>Department</th>
                <th>Roles</th>
                <th>Status</th>
                <th>Last sign-in</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {users.data!.users.map((u) => (
                <tr key={u.id}>
                  <td>
                    <strong>{u.displayName}</strong>
                    <div className="xsmall muted">{u.email}</div>
                  </td>
                  <td className="small">
                    {u.department ?? "—"}
                    <div className="xsmall muted">{u.jobRole}</div>
                  </td>
                  <td>
                    <div className="row" style={{ gap: 4 }}>
                      {u.roles.map((r) => (
                        <span key={r} className="chip">
                          {titleCase(r)}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td>
                    <span className={`badge ${u.status === "active" ? "" : "warning"}`}>{titleCase(u.status)}</span>
                  </td>
                  <td className="small">{u.lastLoginAt ? dateTime(u.lastLoginAt) : "—"}</td>
                  <td>
                    <div className="row" style={{ gap: 4, flexWrap: "nowrap" }}>
                      <button className="btn small" onClick={() => setEditing(u)}>
                        Edit
                      </button>
                      {u.roles.includes("learner") && (
                        <button className="btn ghost small" onClick={() => setViewing(u)}>
                          Skills…
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  );
}

function UserForm({ meta, user, selfId, onDone }: { meta: AdminMeta; user: UserRow | null; selfId: string; onDone: () => void }) {
  const [form, setForm] = useState({
    email: user?.email ?? "",
    displayName: user?.displayName ?? "",
    password: "",
    departmentId: user?.departmentId ?? "",
    jobRole: user?.jobRole ?? "",
    roles: user?.roles ?? ["learner"],
    audienceSegments: user?.audienceSegments ?? ["all_users"],
    managerDepartmentIds: user?.managerDepartmentIds ?? [],
    status: user?.status ?? "active",
  });
  const save = useMutation({
    mutationFn: () => {
      const body = {
        displayName: form.displayName,
        departmentId: form.departmentId || null,
        jobRole: form.jobRole,
        roles: form.roles,
        audienceSegments: form.audienceSegments,
        managerDepartmentIds: form.managerDepartmentIds,
      };
      return user ? patch(`/admin/users/${user.id}`, { ...body, status: form.status }) : post("/admin/users", { ...body, email: form.email, password: form.password });
    },
    onSuccess: onDone,
  });
  const toggle = (key: "roles" | "audienceSegments" | "managerDepartmentIds", value: string) =>
    setForm((f) => ({ ...f, [key]: f[key].includes(value) ? f[key].filter((v) => v !== value) : [...f[key], value] }));

  return (
    <form
      className="card stack"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <div className="row between">
        <h2>{user ? `Edit ${user.displayName}` : "Add person"}</h2>
        <button type="button" className="btn ghost small" onClick={onDone}>
          Cancel
        </button>
      </div>
      {save.error ? <ErrorNotice error={save.error} /> : null}
      <div className="grid three">
        {!user && (
          <label className="field">
            Email
            <input className="input" type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          </label>
        )}
        <label className="field">
          Display name
          <input className="input" required value={form.displayName} onChange={(e) => setForm({ ...form, displayName: e.target.value })} />
        </label>
        {!user && (
          <label className="field">
            Initial password (12+ characters)
            <input className="input" type="password" autoComplete="new-password" required minLength={12} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
          </label>
        )}
        <label className="field">
          Department
          <select className="input" value={form.departmentId} onChange={(e) => setForm({ ...form, departmentId: e.target.value })}>
            <option value="">None</option>
            {meta.departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          Job role
          <input className="input" required value={form.jobRole} onChange={(e) => setForm({ ...form, jobRole: e.target.value })} />
        </label>
        {user && (
          <label className="field">
            Status
            <select className="input" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })} disabled={user.id === selfId}>
              <option value="active">Active</option>
              <option value="disabled">Disabled</option>
            </select>
          </label>
        )}
      </div>
      <fieldset style={{ border: "none", padding: 0, margin: 0 }} className="stack tight">
        <legend className="small secondary" style={{ fontWeight: 500 }}>
          Roles
        </legend>
        <div className="grid two" style={{ gap: 6 }}>
          {meta.roles.map((r) => (
            <label key={r.id} className="row small" style={{ flexWrap: "nowrap", alignItems: "flex-start", gap: 8 }}>
              <input type="checkbox" checked={form.roles.includes(r.id)} onChange={() => toggle("roles", r.id)} />
              <span>
                <strong>{titleCase(r.id)}</strong> <span className="muted xsmall">— {r.description}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      {form.roles.includes("manager") && (
        <fieldset style={{ border: "none", padding: 0, margin: 0 }} className="stack tight">
          <legend className="small secondary" style={{ fontWeight: 500 }}>
            Departments this manager can see (aggregate only)
          </legend>
          <div className="row">
            {meta.departments.map((d) => (
              <label key={d.id} className="chip" style={{ gap: 6 }}>
                <input type="checkbox" checked={form.managerDepartmentIds.includes(d.id)} onChange={() => toggle("managerDepartmentIds", d.id)} /> {d.name}
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <fieldset style={{ border: "none", padding: 0, margin: 0 }} className="stack tight">
        <legend className="small secondary" style={{ fontWeight: 500 }}>
          Audience segments (which scenarios apply)
        </legend>
        <div className="row">
          {meta.audienceSegments.map((s) => (
            <label key={s.id} className="chip" style={{ gap: 6 }} title={s.description}>
              <input type="checkbox" checked={form.audienceSegments.includes(s.id)} onChange={() => toggle("audienceSegments", s.id)} /> {s.name}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="row">
        <button className="btn primary" type="submit" disabled={save.isPending}>
          Save
        </button>
      </div>
    </form>
  );
}

function IndividualSkills({ user, onClose }: { user: UserRow; onClose: () => void }) {
  const [purpose, setPurpose] = useState("");
  const [submitted, setSubmitted] = useState<string | null>(null);
  const skills = useQuery({
    queryKey: ["individual", user.id, submitted],
    queryFn: () => get<{ notice: string; skills: Array<{ id: string; name: string; level: Level; trend: string; evidenceCount: number; explanation: string }> }>(`/admin/users/${user.id}/skills`, { purpose: submitted! }),
    enabled: submitted !== null,
  });
  return (
    <Card title={`Individual skill profile — ${user.displayName}`} actions={<button className="btn ghost small" onClick={onClose}>Close</button>}>
      {submitted === null ? (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            setSubmitted(purpose);
          }}
        >
          <div className="callout">Individual data exists to support learning. Access is recorded in the audit log with the purpose you give.</div>
          <label className="field">
            Purpose of access
            <input className="input" required minLength={10} value={purpose} onChange={(e) => setPurpose(e.target.value)} placeholder="e.g. Preparing a supportive coaching conversation requested by the learner" />
          </label>
          <button className="btn primary" type="submit" style={{ alignSelf: "flex-start" }}>
            View profile
          </button>
        </form>
      ) : skills.isLoading ? (
        <Loading />
      ) : skills.error ? (
        <ErrorNotice error={skills.error} />
      ) : (
        <div className="stack">
          <p className="small muted">{skills.data!.notice}</p>
          <table className="data">
            <thead>
              <tr>
                <th>Skill</th>
                <th>Level</th>
                <th>Trend</th>
                <th>Evidence</th>
              </tr>
            </thead>
            <tbody>
              {skills.data!.skills.map((s) => (
                <tr key={s.id}>
                  <td>{s.name}</td>
                  <td>
                    <LevelMeter level={s.level} compact />
                  </td>
                  <td>
                    <TrendBadge trend={s.trend} />
                  </td>
                  <td className="xsmall secondary">{s.explanation}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

// ---------------------------------------------------------------- Maturity, indicators & settings

interface MaturityDto {
  assessments: Array<{ id: string; stage: number; notes: string; assessedAt: string; assessedBy: string }>;
  evidence: Record<string, boolean | number>;
}

const STAGES = ["No Security Awareness", "Compliance Focused", "Promoting Awareness & Behavior Change", "Long-term Sustainment & Culture Change", "Metrics Framework"];

export function ProgramSettingsPage() {
  const queryClient = useQueryClient();
  const maturity = useQuery({ queryKey: ["maturity"], queryFn: () => get<MaturityDto>("/program/maturity") });
  const indicators = useQuery({
    queryKey: ["indicators"],
    queryFn: () => get<{ indicators: string[]; entries: Array<{ id: string; month: string; indicator: string; value: number; source: string; enteredBy: string }> }>("/program/indicators"),
  });
  const settings = useQuery({
    queryKey: ["settings"],
    queryFn: () => get<{ settings: { orgName: string; minAggregateGroupSize: number; abandonAfterHours: number; eventRetentionDays: number | null }; scoringConfig: { version: number; description: string } }>("/program/settings"),
  });
  const [stage, setStage] = useState(3);
  const [notes, setNotes] = useState("");
  const [indicatorForm, setIndicatorForm] = useState({ month: new Date().toISOString().slice(0, 7), indicator: "reported_suspicious_emails", value: "", source: "" });

  const recordMaturity = useMutation({
    mutationFn: () => post("/program/maturity", { stage, notes }),
    onSuccess: () => {
      setNotes("");
      void queryClient.invalidateQueries({ queryKey: ["maturity"] });
    },
  });
  const recordIndicator = useMutation({
    mutationFn: () => post("/program/indicators", { ...indicatorForm, value: Number(indicatorForm.value) }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["indicators"] }),
  });
  const saveSettings = useMutation({
    mutationFn: (body: Record<string, number | null>) => patch("/program/settings", body),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["settings"] }),
  });

  if (maturity.isLoading || indicators.isLoading || settings.isLoading) return <Loading />;
  const s = settings.data?.settings;

  return (
    <>
      <PageHeader eyebrow="Program" title="Maturity & settings" description="Program-level records: maturity self-assessment, operational indicators and privacy settings." />
      <div className="grid two">
        <Card title="Maturity self-assessment" subtitle="SANS Security Awareness Maturity Model stages. A dated human judgment with notes — not an automatic score.">
          <div className="stack">
            <div className="callout small">
              <strong>What the platform currently measures</strong>
              <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>
                {Object.entries(maturity.data?.evidence ?? {}).map(([k, v]) => (
                  <li key={k}>
                    {titleCase(k.replace(/([A-Z])/g, "_$1").toLowerCase())}: <strong>{typeof v === "boolean" ? (v ? "yes" : "no") : v}</strong>
                  </li>
                ))}
              </ul>
            </div>
            <label className="field">
              Stage
              <select className="input" value={stage} onChange={(e) => setStage(Number(e.target.value))}>
                {STAGES.map((name, i) => (
                  <option key={name} value={i + 1}>
                    {i + 1}. {name}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              Rationale and gaps (min. 20 characters)
              <textarea className="input" value={notes} onChange={(e) => setNotes(e.target.value)} />
            </label>
            {recordMaturity.error ? <ErrorNotice error={recordMaturity.error} /> : null}
            <button className="btn primary" style={{ alignSelf: "flex-start" }} disabled={notes.trim().length < 20 || recordMaturity.isPending} onClick={() => recordMaturity.mutate()}>
              Record assessment
            </button>
            <div className="divider" />
            {maturity.data?.assessments.map((a) => (
              <div key={a.id} className="stack tight small">
                <strong>
                  Stage {a.stage}: {STAGES[a.stage - 1]}
                </strong>
                <span className="secondary">{a.notes}</span>
                <span className="xsmall muted">
                  {a.assessedBy} · {date(a.assessedAt)}
                </span>
              </div>
            ))}
          </div>
        </Card>
        <div className="stack" style={{ gap: 16 }}>
          <Card title="Operational indicators" subtitle="Monthly figures from security operations, shown to leadership as context.">
            <form
              className="grid two"
              onSubmit={(e) => {
                e.preventDefault();
                recordIndicator.mutate();
              }}
            >
              <label className="field">
                Month
                <input className="input" type="month" value={indicatorForm.month} onChange={(e) => setIndicatorForm({ ...indicatorForm, month: e.target.value })} />
              </label>
              <label className="field">
                Indicator
                <select className="input" value={indicatorForm.indicator} onChange={(e) => setIndicatorForm({ ...indicatorForm, indicator: e.target.value })}>
                  {indicators.data?.indicators.map((i) => (
                    <option key={i} value={i}>
                      {titleCase(i)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                Value
                <input className="input" type="number" min={0} required value={indicatorForm.value} onChange={(e) => setIndicatorForm({ ...indicatorForm, value: e.target.value })} />
              </label>
              <label className="field">
                Source
                <input className="input" required minLength={2} value={indicatorForm.source} onChange={(e) => setIndicatorForm({ ...indicatorForm, source: e.target.value })} />
              </label>
              <div>
                <button className="btn" type="submit" disabled={recordIndicator.isPending}>
                  Save indicator
                </button>
              </div>
            </form>
            {recordIndicator.error ? <ErrorNotice error={recordIndicator.error} /> : null}
            <table className="data" style={{ marginTop: 12 }}>
              <tbody>
                {indicators.data?.entries.slice(0, 8).map((e) => (
                  <tr key={e.id}>
                    <td className="small">{e.month}</td>
                    <td className="small">{titleCase(e.indicator)}</td>
                    <td className="num">{e.value}</td>
                    <td className="xsmall muted">{e.source}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
          {s && (
            <Card title="Privacy & data settings">
              <div className="stack">
                <label className="field">
                  Minimum group size for aggregate reports
                  <input className="input" type="number" min={3} max={50} defaultValue={s.minAggregateGroupSize} onBlur={(e) => saveSettings.mutate({ minAggregateGroupSize: Number(e.target.value) })} />
                </label>
                <label className="field">
                  Mark unfinished scenarios as abandoned after (hours)
                  <input className="input" type="number" min={1} max={720} defaultValue={s.abandonAfterHours} onBlur={(e) => saveSettings.mutate({ abandonAfterHours: Number(e.target.value) })} />
                </label>
                <label className="field">
                  Behavioral event retention (days, empty = keep)
                  <input
                    className="input"
                    type="number"
                    min={30}
                    defaultValue={s.eventRetentionDays ?? ""}
                    onBlur={(e) => saveSettings.mutate({ eventRetentionDays: e.target.value ? Number(e.target.value) : null })}
                  />
                </label>
                <p className="xsmall muted">
                  No legal retention period is assumed — set this according to your organization's policy and applicable law. Deletion runs with <code>npm run retention:apply</code>.
                </p>
                {saveSettings.error ? <ErrorNotice error={saveSettings.error} /> : saveSettings.isSuccess ? <span className="xsmall muted">Saved.</span> : null}
                <p className="xsmall muted">
                  Active scoring configuration: v{settings.data!.scoringConfig.version}. {settings.data!.scoringConfig.description}
                </p>
              </div>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}

// ---------------------------------------------------------------- Audit

export function AuditPage() {
  const [action, setAction] = useState("");
  const audit = useQuery({
    queryKey: ["audit", action],
    queryFn: () => get<{ entries: Array<{ id: number; action: string; targetType: string | null; targetId: string | null; ip: string | null; occurredAt: string; details: unknown; actor: string | null }> }>("/audit", { action: action || undefined }),
  });
  return (
    <>
      <PageHeader
        eyebrow="Governance"
        title="Audit log"
        description="Append-only record of sign-ins, administrative changes, content lifecycle events and access to individual data."
        actions={
          <select className="input" value={action} onChange={(e) => setAction(e.target.value)} aria-label="Filter action">
            <option value="">All actions</option>
            {["auth.login_succeeded", "auth.login_failed", "individual.skills_viewed", "user.created", "user.updated", "scenario.transitioned", "campaign.created", "program.maturity_recorded", "program.settings_changed", "derived.rebuilt"].map((a) => (
              <option key={a}>{a}</option>
            ))}
          </select>
        }
      />
      {audit.isLoading ? (
        <Loading />
      ) : audit.error ? (
        <ErrorNotice error={audit.error} />
      ) : (
        <Card className="flush">
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>When</th>
                  <th>Actor</th>
                  <th>Action</th>
                  <th>Target</th>
                  <th>Details</th>
                </tr>
              </thead>
              <tbody>
                {audit.data!.entries.map((e) => (
                  <tr key={e.id}>
                    <td className="small">{dateTime(e.occurredAt)}</td>
                    <td className="small">{e.actor ?? <span className="muted">system / unknown</span>}</td>
                    <td className="mono xsmall">{e.action}</td>
                    <td className="xsmall muted">{e.targetType ? `${e.targetType} ${e.targetId?.slice(0, 8) ?? ""}` : "—"}</td>
                    <td className="mono xsmall" style={{ maxWidth: 360, wordBreak: "break-word" }}>
                      {JSON.stringify(e.details)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </>
  );
}

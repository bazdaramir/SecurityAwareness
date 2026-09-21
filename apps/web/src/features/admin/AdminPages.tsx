import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { get, patch, post } from "../../api/client";
import { useAuth } from "../../api/auth";
import { Card, Empty, ErrorNotice, LevelMeter, Loading, PageHeader, TrendBadge, type Level } from "../../components/ui";
import { date, dateTime, num, pct, titleCase } from "../../lib/format";
import { useLanguage } from "../../lib/i18n";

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

const CAMPAIGN_STATUS_FA: Record<string, { label: string; badgeClass: string }> = {
  active: { label: "فعال و در جریان", badgeClass: "good" },
  draft: { label: "پیش‌نویس", badgeClass: "" },
  closed: { label: "پایان‌یافته", badgeClass: "warning" },
};

const CAMPAIGN_STATUS_EN: Record<string, { label: string; badgeClass: string }> = {
  active: { label: "Active", badgeClass: "good" },
  draft: { label: "Draft", badgeClass: "" },
  closed: { label: "Closed", badgeClass: "warning" },
};

export function CampaignsPage() {
  const queryClient = useQueryClient();
  const { isFa, t } = useLanguage();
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

  if (campaigns.isLoading) return <Loading label={t("در حال دریافت فهرست کمپین‌ها...", "Loading campaigns...")} />;
  if (campaigns.error) return <ErrorNotice error={campaigns.error} />;

  return (
    <div className={isFa ? "rtl" : "ltr"} style={{ direction: isFa ? "rtl" : "ltr", textAlign: isFa ? "right" : "left" }}>
      <PageHeader
        eyebrow={t("مدیریت برنامه آگاهی‌بخشی", "Program Operations")}
        title={t("کمپین‌های آموزشی هدفمند", "Targeted Campaigns")}
        description={t(
          "تخصیص سناریوهای مشخص به گروه‌ها یا دپارتمان‌ها در یک بازه زمانی خاص — برای مثال پس از وقوع یک حادثه امنیتی یا ظهور الگوی جدید حمله. توصیه‌های تطبیقی سیستم همزمان به کار خود ادامه می‌دهند.",
          "Assign specific scenarios to groups or cohorts over a defined window (e.g., following an incident or emerging threat). Adaptive recommendations continue in parallel."
        )}
        actions={
          <button className="btn primary" onClick={() => setCreating((v) => !v)}>
            {creating ? t("انصراف", "Cancel") : t("➕ ایجاد کمپین جدید", "➕ New Campaign")}
          </button>
        }
      />
      {creating && <CampaignForm departments={meta.data?.departments ?? []} scenarios={library.data?.scenarios ?? []} onDone={() => setCreating(false)} />}
      {status.error ? <ErrorNotice error={status.error} /> : null}

      <Card className="flush glass-card" style={{ marginTop: 16 }}>
        {campaigns.data!.campaigns.length === 0 ? (
          <Empty>{t("هنوز هیچ کمپینی تعریف نشده است.", "No campaigns created yet.")}</Empty>
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th style={{ width: "28%" }}>{t("عنوان کمپین و هدف", "Name & Description")}</th>
                  <th style={{ width: "16%" }}>{t("سناریوهای مشمول", "Scenarios")}</th>
                  <th style={{ width: "16%" }}>{t("بازه زمانی اجرا", "Dates")}</th>
                  <th className="num" style={{ width: "10%" }}>{t("مشارکت‌کنندگان", "Participants")}</th>
                  <th className="num" style={{ width: "10%", color: "#0d9488" }}>{t("تکمیل ۱۰۰٪", "Completion")}</th>
                  <th style={{ width: "12%", textAlign: "center" }}>{t("وضعیت", "Status")}</th>
                  <th style={{ width: "8%", textAlign: "center" }}>{t("عملیات", "Action")}</th>
                </tr>
              </thead>
              <tbody>
                {campaigns.data!.campaigns.map((c) => {
                  const statusMap = isFa ? CAMPAIGN_STATUS_FA : CAMPAIGN_STATUS_EN;
                  const statusInfo = statusMap[c.status] || { label: c.status, badgeClass: "" };
                  return (
                    <tr key={c.id}>
                      <td>
                        <strong style={{ fontSize: "0.95rem", color: "var(--ink)" }}>{c.name}</strong>
                        <div className="xsmall muted" style={{ marginTop: 2 }}>{c.description}</div>
                      </td>
                      <td className="mono xsmall" style={{ direction: "ltr", textAlign: isFa ? "right" : "left" }}>
                        {c.scenarios.join(isFa ? "، " : ", ")}
                      </td>
                      <td className="small" style={{ color: "var(--ink-muted)" }}>
                        {c.startsAt ? date(c.startsAt) : "—"} {t("تا", "to")} {c.endsAt ? date(c.endsAt) : t("نامحدود", "Open")}
                      </td>
                      <td className="num">{num(c.participants)} {t("نفر", "")}</td>
                      <td className="num" style={{ fontWeight: 700, color: "#0d9488" }}>
                        {c.participants ? pct(c.completedParticipants / c.participants) : "—"}
                      </td>
                      <td style={{ textAlign: "center" }}>
                        <span className={`badge ${statusInfo.badgeClass}`}>
                          {statusInfo.label}
                        </span>
                      </td>
                      <td style={{ textAlign: "center" }}>
                        {c.status === "draft" && (
                          <button className="btn small primary" onClick={() => status.mutate({ id: c.id, to: "active" })}>
                            {t("فعال‌سازی", "Launch")}
                          </button>
                        )}
                        {c.status === "active" && (
                          <button className="btn small" onClick={() => status.mutate({ id: c.id, to: "closed" })}>
                            {t("خاتمه", "Close")}
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

function CampaignForm({ departments, scenarios, onDone }: { departments: Array<{ id: string; name: string }>; scenarios: Array<{ key: string; title: string }>; onDone: () => void }) {
  const queryClient = useQueryClient();
  const { t } = useLanguage();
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
      className="card stack glass-card"
      style={{ marginBottom: 20 }}
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        create.mutate();
      }}
    >
      <div className="row between">
        <h2 style={{ fontSize: "1.15rem", fontWeight: 700, margin: 0 }}>{t("تعریف کمپین آموزشی جدید", "Create New Campaign")}</h2>
        <button type="button" className="btn ghost small" onClick={onDone}>
          {t("انصراف", "Cancel")}
        </button>
      </div>
      {create.error ? <ErrorNotice error={create.error} /> : null}
      <div className="grid two">
        <label className="field">
          {t("نام کمپین", "Campaign Name")}
          <input className="input" required minLength={3} placeholder={t("مثال: کمپین مقابله با جعل هویت مدیران ارشد", "e.g., Executive Impersonation Awareness")} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </label>
        <label className="field">
          {t("هدف و ضرورت کمپین", "Description & Purpose")}
          <input className="input" placeholder={t("علت برگزاری و گروه مخاطب هدف...", "Target audience & context...")} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
        </label>
        <label className="field">
          {t("تاریخ شروع", "Start Date")}
          <input className="input" type="date" value={form.startsAt} onChange={(e) => setForm({ ...form, startsAt: e.target.value })} />
        </label>
        <label className="field">
          {t("تاریخ پایان و مهلت", "End Date")}
          <input className="input" type="date" value={form.endsAt} onChange={(e) => setForm({ ...form, endsAt: e.target.value })} />
        </label>
      </div>

      <fieldset className="stack tight" style={{ border: "none", padding: 0, margin: "10px 0 0 0" }}>
        <legend className="small secondary" style={{ fontWeight: 600, marginBottom: 6 }}>
          {t("انتخاب سناریوهای کمپین (حداقل یک سناریو انتخاب شود)", "Campaign Scenarios (Select at least one)")}
        </legend>
        <div className="row" style={{ gap: 8 }}>
          {scenarios.map((s) => (
            <label key={s.key} className="chip" style={{ cursor: "pointer", gap: 6, padding: "6px 10px" }}>
              <input type="checkbox" checked={form.scenarioKeys.includes(s.key)} onChange={() => toggle("scenarioKeys", s.key)} /> {s.title}
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset className="stack tight" style={{ border: "none", padding: 0, margin: "10px 0 0 0" }}>
        <legend className="small secondary" style={{ fontWeight: 600, marginBottom: 6 }}>
          {t("دپارتمان‌های هدف (در صورت عدم انتخاب، برای کل کارکنان اعمال می‌شود)", "Target Departments (Leave blank for all employees)")}
        </legend>
        <div className="row" style={{ gap: 8 }}>
          {departments.map((d) => (
            <label key={d.id} className="chip" style={{ cursor: "pointer", gap: 6, padding: "6px 10px" }}>
              <input type="checkbox" checked={form.departmentIds.includes(d.id)} onChange={() => toggle("departmentIds", d.id)} /> {d.name}
            </label>
          ))}
        </div>
      </fieldset>

      <div className="row" style={{ marginTop: 12 }}>
        <button className="btn primary" type="submit" disabled={create.isPending || form.scenarioKeys.length === 0}>
          {t("ذخیره به عنوان پیش‌نویس", "Save as Draft")}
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

const ROLE_NAMES_FA: Record<string, string> = {
  admin: "راهبر ارشد سیستم (Admin)",
  manager: "مدیر / سرپرست واحد (Manager)",
  author: "طراح محتوا و سناریو (Author)",
  auditor: "ممیز و ناظر امنیتی (Auditor)",
  learner: "فراگیر / کاربر عادی (Learner)",
};

const JOB_ROLES_FA: Record<string, string> = {
  "Software Engineer": "مهندس نرم‌افزار / توسعه‌دهنده",
  "Finance Specialist": "کارشناس امور مالی و حسابداری",
  "HR Specialist": "کارشناس منابع انسانی",
  "Sales Representative": "کارشناس فروش و بازاریابی",
  "Customer Support": "پشتیبانی مشتریان و عملیات",
  "Executive": "مدیر ارشد سازمانی",
  "IT Administrator": "راهبر فناوری اطلاعات و سیستم‌ها",
};

export function PeoplePage() {
  const { me } = useAuth();
  const queryClient = useQueryClient();
  const { isFa, t } = useLanguage();
  const [q, setQ] = useState("");
  const users = useQuery({ queryKey: ["users", q], queryFn: () => get<{ users: UserRow[] }>("/admin/users", { q: q || undefined }) });
  const meta = useQuery({ queryKey: ["admin-meta"], queryFn: () => get<AdminMeta>("/admin/meta") });
  const [editing, setEditing] = useState<UserRow | "new" | null>(null);
  const [viewing, setViewing] = useState<UserRow | null>(null);

  if (users.isLoading || meta.isLoading) return <Loading label={t("در حال دریافت فهرست کاربران...", "Loading users...")} />;
  if (users.error) return <ErrorNotice error={users.error} />;

  return (
    <div className={isFa ? "rtl" : "ltr"} style={{ direction: isFa ? "rtl" : "ltr", textAlign: isFa ? "right" : "left" }}>
      <PageHeader
        eyebrow={t("مدیریت دسترسی‌ها و سازمان", "Identity & Access")}
        title={t("کاربران، نقش‌ها و سطوح دسترسی", "Users & Roles")}
        description={t(
          "حساب‌های کاربری توسط راهبران تعریف می‌شوند و نقش‌ها بر اساس اصل حداقل دسترسی (Least Privilege) تفکیک گردیده‌اند.",
          "User accounts and scoped role assignments following the principle of least privilege."
        )}
        actions={
          <>
            <input className="input" placeholder={t("جستجوی نام یا ایمیل...", "Search name or email...")} value={q} onChange={(e) => setQ(e.target.value)} style={{ width: 220 }} aria-label={t("جستجو", "Search")} />
            <button className="btn primary" onClick={() => setEditing("new")}>
              {t("➕ افزودن کاربر جدید", "➕ Add User")}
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

      <Card className="flush glass-card" style={{ marginTop: 16 }}>
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th style={{ width: "26%" }}>{t("نام و نشانی ایمیل", "Name & Email")}</th>
                <th style={{ width: "22%" }}>{t("دپارتمان و عنوان شغلی", "Department & Job Role")}</th>
                <th style={{ width: "20%" }}>{t("نقش‌های دسترسی", "Assigned Roles")}</th>
                <th style={{ width: "10%", textAlign: "center" }}>{t("وضعیت", "Status")}</th>
                <th style={{ width: "12%" }}>{t("آخرین ورود", "Last Login")}</th>
                <th style={{ width: "10%", textAlign: "center" }}>{t("عملیات", "Action")}</th>
              </tr>
            </thead>
            <tbody>
              {users.data!.users.map((u) => (
                <tr key={u.id}>
                  <td>
                    <strong style={{ fontSize: "0.95rem", color: "var(--ink)" }}>{u.displayName}</strong>
                    <div className="xsmall muted mono" style={{ direction: "ltr", textAlign: isFa ? "right" : "left" }}>{u.email}</div>
                  </td>
                  <td className="small">
                    <span style={{ fontWeight: 600 }}>{u.department ?? "—"}</span>
                    <div className="xsmall muted">{isFa ? (JOB_ROLES_FA[u.jobRole] || u.jobRole) : u.jobRole}</div>
                  </td>
                  <td>
                    <div className="row" style={{ gap: 4 }}>
                      {u.roles.map((r) => (
                        <span key={r} className="chip" style={{ fontSize: "0.72rem", padding: "2px 6px" }}>
                          {isFa ? (ROLE_NAMES_FA[r] ? ROLE_NAMES_FA[r].split(" ")[0] : titleCase(r)) : titleCase(r)}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td style={{ textAlign: "center" }}>
                    <span className={`badge ${u.status === "active" ? "good" : "warning"}`}>
                      {u.status === "active" ? t("فعال", "Active") : t("غیرفعال", "Disabled")}
                    </span>
                  </td>
                  <td className="small" style={{ color: "var(--ink-muted)" }}>{u.lastLoginAt ? dateTime(u.lastLoginAt) : "—"}</td>
                  <td style={{ textAlign: "center" }}>
                    <div className="row" style={{ gap: 4, flexWrap: "nowrap", justifyContent: "center" }}>
                      <button className="btn small" onClick={() => setEditing(u)}>
                        {t("ویرایش", "Edit")}
                      </button>
                      {u.roles.includes("learner") && (
                        <button className="btn ghost small" onClick={() => setViewing(u)} title={t("مشاهده شناسنامه مهارت", "View Skill Profile")}>
                          {t("مهارت‌ها", "Skills")}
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
    </div>
  );
}

function UserForm({ meta, user, selfId, onDone }: { meta: AdminMeta; user: UserRow | null; selfId: string; onDone: () => void }) {
  const { isFa, t } = useLanguage();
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
      className="card stack glass-card"
      style={{ marginBottom: 20 }}
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <div className="row between">
        <h2 style={{ fontSize: "1.15rem", fontWeight: 700, margin: 0 }}>
          {user ? t(`ویرایش اطلاعات کاربر: ${user.displayName}`, `Edit User: ${user.displayName}`) : t("افزودن کاربر جدید", "Add New User")}
        </h2>
        <button type="button" className="btn ghost small" onClick={onDone}>
          {t("انصراف", "Cancel")}
        </button>
      </div>
      {save.error ? <ErrorNotice error={save.error} /> : null}
      <div className="grid three">
        {!user && (
          <label className="field">
            {t("نشانی ایمیل", "Email")}
            <input className="input" type="email" required style={{ direction: "ltr" }} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          </label>
        )}
        <label className="field">
          {t("نام و نام خانوادگی", "Display Name")}
          <input className="input" required value={form.displayName} onChange={(e) => setForm({ ...form, displayName: e.target.value })} />
        </label>
        {!user && (
          <label className="field">
            {t("گذرواژه اولیه (حداقل ۱۲ نویسه)", "Initial Password (min 12 chars)")}
            <input className="input" type="password" autoComplete="new-password" required minLength={12} style={{ direction: "ltr" }} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
          </label>
        )}
        <label className="field">
          {t("دپارتمان / واحد", "Department")}
          <select className="input" value={form.departmentId} onChange={(e) => setForm({ ...form, departmentId: e.target.value })}>
            <option value="">{t("بدون دپارتمان", "No Department")}</option>
            {meta.departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          {t("عنوان و نقش شغلی", "Job Title / Role")}
          <input className="input" required placeholder={t("مثال: کارشناس ارشد امور مالی", "e.g., Senior Accountant")} value={form.jobRole} onChange={(e) => setForm({ ...form, jobRole: e.target.value })} />
        </label>
        {user && (
          <label className="field">
            {t("وضعیت حساب", "Account Status")}
            <select className="input" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })} disabled={user.id === selfId}>
              <option value="active">{t("فعال", "Active")}</option>
              <option value="disabled">{t("غیرفعال (مسدود)", "Disabled")}</option>
            </select>
          </label>
        )}
      </div>

      <fieldset style={{ border: "none", padding: 0, margin: "10px 0 0 0" }} className="stack tight">
        <legend className="small secondary" style={{ fontWeight: 600, marginBottom: 6 }}>
          {t("نقش‌های دسترسی در سامانه", "System Roles")}
        </legend>
        <div className="grid two" style={{ gap: 8 }}>
          {meta.roles.map((r) => (
            <label key={r.id} className="row small" style={{ flexWrap: "nowrap", alignItems: "flex-start", gap: 8, background: "var(--surface-2)", padding: 10, borderRadius: 6 }}>
              <input type="checkbox" checked={form.roles.includes(r.id)} onChange={() => toggle("roles", r.id)} style={{ marginTop: 3 }} />
              <div>
                <strong style={{ color: "var(--ink)" }}>{isFa ? (ROLE_NAMES_FA[r.id] || titleCase(r.id)) : titleCase(r.id)}</strong>
                <div className="muted xsmall" style={{ marginTop: 2 }}>{r.description}</div>
              </div>
            </label>
          ))}
        </div>
      </fieldset>

      {form.roles.includes("manager") && (
        <fieldset style={{ border: "none", padding: 0, margin: "10px 0 0 0" }} className="stack tight">
          <legend className="small secondary" style={{ fontWeight: 600, marginBottom: 6 }}>
            {t("دپارتمان‌های تحت نظارت این مدیر (صرفاً گزارشات تجمیعی):", "Supervised Departments (Aggregate reports only):")}
          </legend>
          <div className="row" style={{ gap: 8 }}>
            {meta.departments.map((d) => (
              <label key={d.id} className="chip" style={{ gap: 6, padding: "6px 10px" }}>
                <input type="checkbox" checked={form.managerDepartmentIds.includes(d.id)} onChange={() => toggle("managerDepartmentIds", d.id)} /> {d.name}
              </label>
            ))}
          </div>
        </fieldset>
      )}

      <fieldset style={{ border: "none", padding: 0, margin: "10px 0 0 0" }} className="stack tight">
        <legend className="small secondary" style={{ fontWeight: 600, marginBottom: 6 }}>
          {t("بخش‌بندی مخاطبان (سناریوهای متناسب با این بخش‌ها تخصیص می‌یابد):", "Audience Segments:")}
        </legend>
        <div className="row" style={{ gap: 8 }}>
          {meta.audienceSegments.map((s) => (
            <label key={s.id} className="chip" style={{ gap: 6, padding: "6px 10px" }} title={s.description}>
              <input type="checkbox" checked={form.audienceSegments.includes(s.id)} onChange={() => toggle("audienceSegments", s.id)} /> {s.name}
            </label>
          ))}
        </div>
      </fieldset>

      <div className="row" style={{ marginTop: 14 }}>
        <button className="btn primary" type="submit" disabled={save.isPending}>
          {t("ذخیره اطلاعات کاربر", "Save User")}
        </button>
      </div>
    </form>
  );
}

function IndividualSkills({ user, onClose }: { user: UserRow; onClose: () => void }) {
  const [purpose, setPurpose] = useState("");
  const [submitted, setSubmitted] = useState<string | null>(null);
  const { isFa, t } = useLanguage();
  const skills = useQuery({
    queryKey: ["individual", user.id, submitted],
    queryFn: () => get<{ notice: string; skills: Array<{ id: string; name: string; level: Level; trend: string; evidenceCount: number; explanation: string }> }>(`/admin/users/${user.id}/skills`, { purpose: submitted! }),
    enabled: submitted !== null,
  });

  return (
    <Card title={t(`شناسنامه مهارت‌های فردی — ${user.displayName}`, `Individual Skill Profile — ${user.displayName}`)} actions={<button className="btn ghost small" onClick={onClose}>{t("بستن", "Close")}</button>} className="glass-card" style={{ marginBottom: 20 }}>
      {submitted === null ? (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            setSubmitted(purpose);
          }}
        >
          <div className="callout small" style={{ borderInlineStart: "4px solid var(--accent)", marginBottom: 12 }}>
            {t(
              "اطلاعات فردی صرفاً با هدف پشتیبانی و هدایت آموزشی کارکنان در دسترس است. هرگونه مشاهده پرونده در لاگ ممیزی امنیتی (Audit Log) همراه با هدف ثبت‌شده شما به عنوان سند رسمی ذخیره می‌شود.",
              "Individual data is strictly for coaching and support. All profile views are permanently logged in the Audit Log along with your stated purpose."
            )}
          </div>
          <label className="field">
            {t("علت و ضرورت مشاهده شناسنامه فردی (حداقل ۱۰ نویسه)", "Stated coaching purpose (min 10 chars)")}
            <input className="input" required minLength={10} value={purpose} onChange={(e) => setPurpose(e.target.value)} placeholder={t("مثال: آماده‌سازی جلسه مربی‌گری و رفع اشکال در حوزه فیشینگ به درخواست خود فراگیر", "e.g., Preparing 1:1 coaching session for phishing recognition")} />
          </label>
          <button className="btn primary" type="submit" style={{ alignSelf: "flex-start", marginTop: 8 }}>
            {t("تایید و مشاهده شناسنامه مهارت", "Confirm & View Skill Profile")}
          </button>
        </form>
      ) : skills.isLoading ? (
        <Loading label={t("در حال دریافت شناسنامه مهارت‌های فردی...", "Loading individual profile...")} />
      ) : skills.error ? (
        <ErrorNotice error={skills.error} />
      ) : (
        <div className="stack">
          <p className="small muted">{skills.data!.notice}</p>
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th style={{ width: "30%" }}>{t("عنوان مهارت", "Skill")}</th>
                  <th style={{ width: "20%" }}>{t("سطح تسلط", "Level")}</th>
                  <th style={{ width: "15%" }}>{t("روند تغییرات", "Trend")}</th>
                  <th style={{ width: "35%" }}>{t("شواهد و دلایل ارزیابی", "Evidence & Explanation")}</th>
                </tr>
              </thead>
              <tbody>
                {skills.data!.skills.map((s) => (
                  <tr key={s.id}>
                    <td style={{ fontWeight: 600 }}>{s.name}</td>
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

const STAGES_FA = [
  "فاقد برنامه آگاهی‌بخشی امنیتی (No Security Awareness)",
  "مبتنی بر انطباق و الزامات قانونی (Compliance Focused)",
  "ترویج آگاهی و تغییر رفتار فعال (Promoting Awareness & Behavior Change)",
  "نهادینه‌سازی پایدار و تغییر فرهنگ سازمانی (Long-term Culture Change)",
  "چارچوب جامع مبتنی بر شاخص‌ها و متریک‌ها (Metrics Framework)",
];

const STAGES_EN = [
  "No Security Awareness Program",
  "Compliance Focused",
  "Promoting Awareness & Behavior Change",
  "Long-Term Culture Change",
  "Metrics Framework",
];

const EVIDENCE_LABELS_FA: Record<string, string> = {
  has_policy: "وجود خط‌مشی‌های مصوب امنیتی",
  has_champions_network: "شبکه سفیران امنیت در واحدها",
  metrics_reported_to_executives: "گزارش‌دهی شاخص‌ها به هیئت‌مدیره",
  integrations_active: "اتصال به سیستم‌های لاگ و SIEM",
  adaptive_learning_enabled: "فعال بودن موتور یادگیری تطبیقی",
  active_campaigns_count: "تعداد کمپین‌های فعال",
};

export function ProgramSettingsPage() {
  const queryClient = useQueryClient();
  const { isFa, t } = useLanguage();
  const stages = isFa ? STAGES_FA : STAGES_EN;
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

  if (maturity.isLoading || indicators.isLoading || settings.isLoading) return <Loading label={t("در حال دریافت تنظیمات برنامه...", "Loading program settings...")} />;
  const s = settings.data?.settings;

  return (
    <div className={isFa ? "rtl" : "ltr"} style={{ direction: isFa ? "rtl" : "ltr", textAlign: isFa ? "right" : "left" }}>
      <PageHeader
        eyebrow={t("حکمرانی و تنظیمات سامانه", "Governance & Settings")}
        title={t("سطح بلوغ، شاخص‌های عملیاتی و حریم خصوصی", "Maturity, Operational Indicators & Privacy")}
        description={t(
          "ثبت سوابق کلان برنامه: خودارزیابی مدل بلوغ سازمانی، شاخص‌های ماهانه مرکز عملیات امنیت و تنظیمات حفظ حریم خصوصی فراگیران.",
          "Self-assess SANS maturity, record monthly SOC operational metrics, and configure learner privacy safeguards."
        )}
      />
      <div className="grid two" style={{ marginTop: 16 }}>
        <Card title={t("خودارزیابی سطح بلوغ برنامه (SANS)", "SANS Maturity Self-Assessment")} subtitle={t("مراحل مدل بلوغ SANS Security Awareness؛ یک قضاوت کارشناسی تاریخ‌دار به همراه مستندات و نه صرفاً یک نمره ماشینی.", "Dated expert judgment on program capability stage with supporting rationale:")} className="glass-card">
          <div className="stack" style={{ gap: 14 }}>
            <div className="callout small glass-card">
              <strong>{t("شواهد و ارزیابی‌های فنی پایش‌شده در سامانه:", "Technical Evidence from Platform:")}</strong>
              <ul style={{ margin: "6px 0 0", paddingInlineStart: 18, lineHeight: 1.6 }}>
                {Object.entries(maturity.data?.evidence ?? {}).map(([k, v]) => (
                  <li key={k}>
                    {isFa ? (EVIDENCE_LABELS_FA[k] || titleCase(k.replace(/([A-Z])/g, "_$1").toLowerCase())) : titleCase(k.replace(/([A-Z])/g, "_$1").toLowerCase())}: <strong>{typeof v === "boolean" ? (v ? t("بله", "Yes") : t("خیر", "No")) : v}</strong>
                  </li>
                ))}
              </ul>
            </div>
            <label className="field">
              {t("سطح بلوغ هدف", "Target Maturity Stage")}
              <select className="input" value={stage} onChange={(e) => setStage(Number(e.target.value))}>
                {stages.map((name, i) => (
                  <option key={name} value={i + 1}>
                    {t(`مرحله ${i + 1}: `, `Stage ${i + 1}: `)}{name}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              {t("مستندات، استدلال و شکاف‌های موجود (حداقل ۲۰ نویسه)", "Rationale & Gaps (min 20 chars)")}
              <textarea className="input" rows={3} placeholder={t("شرح دستاوردها و اقدامات انجام شده در این دوره...", "Summary of accomplishments and focus areas...")} value={notes} onChange={(e) => setNotes(e.target.value)} />
            </label>
            {recordMaturity.error ? <ErrorNotice error={recordMaturity.error} /> : null}
            <button className="btn primary" style={{ alignSelf: "flex-start" }} disabled={notes.trim().length < 20 || recordMaturity.isPending} onClick={() => recordMaturity.mutate()}>
              {t("ثبت ارزیابی جدید بلوغ", "Record Assessment")}
            </button>
            <div className="divider" />
            <h4 style={{ margin: "4px 0 8px 0", fontSize: "0.95rem" }}>{t("سوابق ارزیابی‌های قبلی:", "Previous Assessments:")}</h4>
            {maturity.data?.assessments.map((a) => (
              <div key={a.id} className="stack tight small" style={{ background: "var(--surface-2)", padding: 10, borderRadius: 6 }}>
                <strong style={{ color: "var(--accent)" }}>
                  {t(`مرحله ${a.stage}: `, `Stage ${a.stage}: `)}{stages[a.stage - 1]}
                </strong>
                <span className="secondary" style={{ lineHeight: 1.5 }}>{a.notes}</span>
                <span className="xsmall muted">
                  {t(`ثبت توسط ${a.assessedBy} · ${date(a.assessedAt)}`, `Assessed by ${a.assessedBy} on ${date(a.assessedAt)}`)}
                </span>
              </div>
            ))}
          </div>
        </Card>

        <div className="stack" style={{ gap: 16 }}>
          <Card title={t("ثبت شاخص‌های عملیاتی امنیت (SOC)", "Record Operational Metrics")} subtitle={t("آمارهای ماهانه مرکز عملیات امنیت جهت نمایش در گزارشات هیئت‌مدیره:", "Monthly incident observations for leadership reports:")} className="glass-card">
            <form
              className="grid two"
              onSubmit={(e) => {
                e.preventDefault();
                recordIndicator.mutate();
              }}
            >
              <label className="field">
                {t("ماه مورد نظر", "Month")}
                <input className="input" type="month" value={indicatorForm.month} onChange={(e) => setIndicatorForm({ ...indicatorForm, month: e.target.value })} />
              </label>
              <label className="field">
                {t("نوع شاخص", "Metric")}
                <select className="input" value={indicatorForm.indicator} onChange={(e) => setIndicatorForm({ ...indicatorForm, indicator: e.target.value })}>
                  {indicators.data?.indicators.map((i) => (
                    <option key={i} value={i}>
                      {titleCase(i)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                {t("مقدار عددی", "Value")}
                <input className="input" type="number" min={0} required value={indicatorForm.value} onChange={(e) => setIndicatorForm({ ...indicatorForm, value: e.target.value })} />
              </label>
              <label className="field">
                {t("منبع داده (سامانه یا تیم)", "Data Source")}
                <input className="input" required minLength={2} placeholder={t("مثال: SIEM / لاگ فایروال", "e.g., SIEM incident log")} value={indicatorForm.source} onChange={(e) => setIndicatorForm({ ...indicatorForm, source: e.target.value })} />
              </label>
              <div>
                <button className="btn" type="submit" disabled={recordIndicator.isPending}>
                  {t("ثبت شاخص", "Add Entry")}
                </button>
              </div>
            </form>
            {recordIndicator.error ? <ErrorNotice error={recordIndicator.error} /> : null}
            <table className="data" style={{ marginTop: 12 }}>
              <thead>
                <tr>
                  <th>{t("ماه", "Month")}</th>
                  <th>{t("شاخص", "Metric")}</th>
                  <th className="num">{t("مقدار", "Value")}</th>
                  <th>{t("منبع", "Source")}</th>
                </tr>
              </thead>
              <tbody>
                {indicators.data?.entries.slice(0, 8).map((e) => (
                  <tr key={e.id}>
                    <td className="small">{e.month}</td>
                    <td className="small">{titleCase(e.indicator)}</td>
                    <td className="num">{num(e.value)}</td>
                    <td className="xsmall muted">{e.source}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>

          {s && (
            <Card title={t("تنظیمات حریم خصوصی و نگهداری داده‌ها", "Privacy & Retention Controls")} className="glass-card">
              <div className="stack" style={{ gap: 12 }}>
                <label className="field">
                  {t("حداقل تعداد افراد برای نمایش گزارشات تجمیعی (جهت جلوگیری از شناسایی فردی)", "Minimum aggregate group size (suppresses small cohorts)")}
                  <input className="input" type="number" min={3} max={50} defaultValue={s.minAggregateGroupSize} onBlur={(e) => saveSettings.mutate({ minAggregateGroupSize: Number(e.target.value) })} />
                </label>
                <label className="field">
                  {t("زمان تلقی سناریوی نیمه‌کاره به عنوان «رهاشده» (بر حسب ساعت)", "Abandon scenario timeout (hours)")}
                  <input className="input" type="number" min={1} max={720} defaultValue={s.abandonAfterHours} onBlur={(e) => saveSettings.mutate({ abandonAfterHours: Number(e.target.value) })} />
                </label>
                <label className="field">
                  {t("مدت نگهداری رویدادهای رفتاری خام (روز؛ خالی = نامحدود)", "Raw event data retention (days; blank = indefinite)")}
                  <input
                    className="input"
                    type="number"
                    min={30}
                    defaultValue={s.eventRetentionDays ?? ""}
                    onBlur={(e) => saveSettings.mutate({ eventRetentionDays: e.target.value ? Number(e.target.value) : null })}
                  />
                </label>
                <p className="xsmall muted" style={{ margin: 0, lineHeight: 1.5 }}>
                  {t(
                    "تنظیمات نگهداری داده بر اساس ضوابط امنیت داده سازمان و قوانین بالادستی اعمال می‌شود.",
                    "Privacy thresholds prevent de-anonymization of individual employee decisions."
                  )}
                </p>
                {saveSettings.error ? <ErrorNotice error={saveSettings.error} /> : saveSettings.isSuccess ? <span className="xsmall good">{t("تنظیمات با موفقیت ذخیره شد.", "Settings updated.")}</span> : null}
                <p className="xsmall muted" style={{ margin: 0 }}>
                  {t(`نسخه فعال فرمول امتیازدهی و سنجش مهارت: v${settings.data!.scoringConfig.version}. ${settings.data!.scoringConfig.description}`, `Active scoring config: v${settings.data!.scoringConfig.version}. ${settings.data!.scoringConfig.description}`)}
                </p>
              </div>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Audit

const AUDIT_ACTIONS_FA: Record<string, string> = {
  "auth.login_succeeded": "ورود موفق به سامانه",
  "auth.login_failed": "تلاش ناموفق برای ورود",
  "individual.skills_viewed": "مشاهده شناسنامه مهارت فردی",
  "user.created": "ایجاد کاربر جدید",
  "user.updated": "ویرایش اطلاعات کاربر",
  "scenario.transitioned": "تغییر وضعیت سناریو",
  "campaign.created": "ایجاد کمپین آموزشی",
  "program.maturity_recorded": "ثبت ارزیابی بلوغ برنامه",
  "program.settings_changed": "تغییر تنظیمات سامانه",
  "derived.rebuilt": "بازسازی محاسبات آماری",
};

export function AuditPage() {
  const [action, setAction] = useState("");
  const { isFa, t } = useLanguage();
  const audit = useQuery({
    queryKey: ["audit", action],
    queryFn: () => get<{ entries: Array<{ id: number; action: string; targetType: string | null; targetId: string | null; ip: string | null; occurredAt: string; details: unknown; actor: string | null }> }>("/audit", { action: action || undefined }),
  });

  return (
    <div className={isFa ? "rtl" : "ltr"} style={{ direction: isFa ? "rtl" : "ltr", textAlign: isFa ? "right" : "left" }}>
      <PageHeader
        eyebrow={t("حکمرانی و ممیزی امنیتی", "Security & Compliance")}
        title={t("دفتر کل وقایع امنیتی و لاگ ممیزی (Audit Log)", "Audit Log")}
        description={t(
          "سوابق دست‌نخورده و غیرقابل تغییر از ورودها، تغییرات مدیریتی، چرخه حیات سناریوها و دسترسی به اطلاعات فردی کاربران.",
          "Append-only immutable record of logins, administrative modifications, scenario lifecycle transitions, and individual skill record access."
        )}
        actions={
          <select className="input" value={action} onChange={(e) => setAction(e.target.value)} aria-label={t("فیلتر نوع رخداد", "Action filter")}>
            <option value="">{t("همه رخدادها", "All Actions")}</option>
            {Object.entries(AUDIT_ACTIONS_FA).map(([key, label]) => (
              <option key={key} value={key}>
                {isFa ? `${label} (${key})` : key}
              </option>
            ))}
          </select>
        }
      />
      {audit.isLoading ? (
        <Loading label={t("در حال دریافت لاگ‌های ممیزی امنیتی...", "Loading audit log...")} />
      ) : audit.error ? (
        <ErrorNotice error={audit.error} />
      ) : (
        <Card className="flush glass-card" style={{ marginTop: 16 }}>
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th style={{ width: "16%" }}>{t("زمان وقوع", "Timestamp")}</th>
                  <th style={{ width: "18%" }}>{t("عامل / کاربر", "Actor")}</th>
                  <th style={{ width: "22%" }}>{t("نوع رخداد امنیتی", "Action")}</th>
                  <th style={{ width: "14%" }}>{t("موجودیت هدف", "Target")}</th>
                  <th style={{ width: "30%" }}>{t("جزئیات فنی رویداد", "Details")}</th>
                </tr>
              </thead>
              <tbody>
                {audit.data!.entries.map((e) => (
                  <tr key={e.id}>
                    <td className="small" style={{ color: "var(--ink-muted)" }}>{dateTime(e.occurredAt)}</td>
                    <td className="small" style={{ fontWeight: 600 }}>{e.actor ?? <span className="muted">{t("سیستم / نامشخص", "System")}</span>}</td>
                    <td>
                      <span className="mono xsmall" style={{ fontWeight: 600, color: "var(--ink)" }}>
                        {isFa ? (AUDIT_ACTIONS_FA[e.action] || e.action) : e.action}
                      </span>
                    </td>
                    <td className="xsmall muted">{e.targetType ? `${e.targetType} ${e.targetId?.slice(0, 8) ?? ""}` : "—"}</td>
                    <td className="mono xsmall" style={{ maxWidth: 360, wordBreak: "break-word", direction: "ltr", textAlign: "left" }}>
                      {JSON.stringify(e.details)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}

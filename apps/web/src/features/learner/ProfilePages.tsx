import { useMutation, useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { get, post } from "../../api/client";
import { BarList, LevelHistory } from "../../components/charts";
import { Card, ChallengeDots, Empty, ErrorNotice, LevelMeter, Loading, OutcomeBadge, PageHeader, TrendBadge, type Level } from "../../components/ui";
import { date, relativeDays, titleCase } from "../../lib/format";
import { useLanguage } from "../../lib/i18n";
import {
  CATEGORIES_DICT,
  cleanExplanationBilingual,
  CUES_DICT,
  DOMAINS_DICT,
  SCENARIOS_DICT,
  SKILLS_DICT,
  useTaxonomy,
} from "../../lib/taxonomy";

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
  const { isFa, t } = useLanguage();
  const taxonomy = useTaxonomy();
  const profile = useQuery({ queryKey: ["profile"], queryFn: () => get<ProfileDto>("/learner/profile") });
  const [expanded, setExpanded] = useState<string | null>(null);

  if (profile.isLoading) return <Loading label={t("در حال دریافت شناسنامه مهارت‌ها...", "Loading skill profile...")} />;
  if (profile.error) return <ErrorNotice error={profile.error} />;
  const p = profile.data;
  if (!p) return null;
  const skills = p.skills ?? [];
  const cuePatterns = p.cuePatterns ?? [];
  const domains = p.domains ?? [];
  const categories = p.categories ?? [];
  const assessed = skills.filter((s) => (s.evidenceCount ?? 0) > 0);
  const patterns = cuePatterns.filter((c) => (c.decisions ?? 0) >= 2);

  return (
    <div className={isFa ? "rtl" : "ltr"} style={{ direction: isFa ? "rtl" : "ltr", textAlign: isFa ? "right" : "left" }}>
      <PageHeader
        eyebrow={t("تمرین و ارزیابی", "Practice & Assessment")}
        title={t("شناسنامه و ماتریس مهارت‌های امنیت سایبری", "Cybersecurity Skills Passport & Matrix")}
        description={t(
          "تصویری زنده و چندبعدی از رفتارهای امنیتی شما بر اساس تصمیمات اتخاذ شده در سناریوها. با تمرین و گذشت زمان به‌روزرسانی می‌شود و یک نمره تک‌بعدی نیست.",
          "A living, multidimensional profile of your cyber habits built from simulation decisions. Updated over time with zero punitive ranking."
        )}
      />
      <div className="grid four">
        <div className="card stat glass-card">
          <span className="label" style={{ fontWeight: 600 }}>{t("مهارت‌های دارای شواهد ارزیابی", "Assessed Skills")}</span>
          <span className="value" style={{ fontWeight: 800 }}>
            {assessed.length}
            <span className="small muted"> / {skills.length}</span>
          </span>
          <span className="xsmall muted">{t("پوشش ارزیابی سازمانی", "Organizational coverage")}</span>
        </div>
        <div className="card stat glass-card">
          <span className="label" style={{ fontWeight: 600 }}>{t("سطح قوی یا مسلط", "Proficient or Strong")}</span>
          <span className="value" style={{ color: "#0d9488", fontWeight: 800 }}>
            {assessed.filter((s) => s.level === "strong" || s.level === "proficient").length}
          </span>
          <span className="xsmall muted">{t("عملکرد در حد استاندارد عالی", "Demonstrated high standard")}</span>
        </div>
        <div className="card stat glass-card">
          <span className="label" style={{ fontWeight: 600 }}>{t("در حال رشد و پیشرفت", "Improving Trajectory")}</span>
          <span className="value" style={{ color: "var(--accent)", fontWeight: 800 }}>
            {assessed.filter((s) => s.trend === "improving").length}
          </span>
          <span className="xsmall muted">{t("روند مثبت در تصمیمات اخیر", "Positive recent momentum")}</span>
        </div>
        <div className="card stat glass-card">
          <span className="label" style={{ fontWeight: 600 }}>{t("نیازمند یادآوری و بازآموزی", "Needs Refresher")}</span>
          <span className="value" style={{ color: "#d97706", fontWeight: 800 }}>
            {assessed.filter((s) => s.stale).length}
          </span>
          <span className="xsmall muted">{t("بیش از ۹۰ روز عدم تمرین", ">90 days since last practiced")}</span>
        </div>
      </div>

      {categories.map((category) => (
        <div key={category} style={{ marginBottom: 20 }}>
          <Card title={taxonomy.categoryName(category)} className="flush glass-card">
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr>
                    <th style={{ width: "34%" }}>{t("عنوان مهارت و استاندارد مرجع", "Skill & Reference Standard")}</th>
                    <th style={{ width: "20%" }}>{t("سطح تسلط", "Demonstrated Level")}</th>
                    <th style={{ width: "15%" }}>{t("روند تغییرات", "Trend")}</th>
                    <th style={{ width: "17%" }}>{t("تاریخچه رفتار", "Trajectory")}</th>
                    <th style={{ width: "14%" }}>{t("آخرین زمان ارزیابی", "Last Assessed")}</th>
                  </tr>
                </thead>
                <tbody>
                  {skills
                    .filter((s) => s.category === category)
                    .map((s) => (
                      <FragmentRow key={s.id} skill={s} expanded={expanded === s.id} onToggle={() => setExpanded(expanded === s.id ? null : s.id)} />
                    ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      ))}

      <div className="grid two" style={{ marginTop: 24 }}>
        <Card className="glass-card" title={t("محرک‌هایی که چالش‌برانگیزتر بوده‌اند", "Challenging Deception Cues")} subtitle={t("سهم تصمیمات پرخطر شما در مواجهه با هر یک از فشارهای روانی فریبکارانه:", "Share of unsafe decisions when psychological pressure cues were present:")}>
          {patterns.length === 0 ? (
            <p className="small muted">{t("با ثبت تصمیمات بیشتر در سناریوها، الگوهای تحلیلی نمایش داده می‌شوند.", "As you practice more scenarios, psychological cue insights will appear.")}</p>
          ) : (
            <BarList
              caption={t("سهم تصمیمات پرخطر به تفکیک محرک و نشانه", "Unsafe decision share by psychological cue")}
              items={[...patterns]
                .sort((a, b) => (b.decisions > 0 ? b.unsafe / b.decisions : 0) - (a.decisions > 0 ? a.unsafe / a.decisions : 0))
                .map((c) => ({
                  id: c.cue,
                  label: taxonomy.cueName(c.cue),
                  value: c.decisions > 0 ? c.unsafe / c.decisions : 0,
                  note: isFa ? `${c.unsafe} از ${c.decisions} تصمیم پرخطر` : `${c.unsafe} of ${c.decisions} unsafe`,
                }))}
            />
          )}
        </Card>
        <Card className="glass-card" title={t("تصمیمات امن به تفکیک موضوع", "Safe Decisions by Domain")} subtitle={t("عملکرد شما در حوزه‌های ده‌گانه آگاهی‌بخشی امنیتی:", "Your demonstrated safe decision rate across threat domains:")}>
          {domains.length === 0 ? (
            <p className="small muted">{t("هنوز تمرینی انجام نشده است.", "No practice sessions yet.")}</p>
          ) : (
            <BarList
              caption={t("نرخ رفتارهای امن در هر حوزه", "Safe behavior rate by domain")}
              items={domains.map((d) => ({
                id: d.domain,
                label: taxonomy.domainName(d.domain),
                value: d.decisions > 0 ? d.safe / d.decisions : 0,
                note: isFa ? `${d.safe} از ${d.decisions} امن` : `${d.safe} of ${d.decisions} safe`,
              }))}
            />
          )}
        </Card>
      </div>
      <p className="xsmall muted" style={{ marginTop: 14 }}>
        {t(
          `سطوح تسلط بر اساس وزن‌دهی زمانی تصمیمات اخیر محاسبه می‌شوند. تصمیمات جدیدتر اثر بیشتری دارند. بروزرسانی تا تاریخ ${date(p.asOf)}.`,
          `Skill levels decay exponentially over time to reflect retention. Recent decisions carry more weight. As of ${date(p.asOf)}.`
        )}
      </p>
    </div>
  );
}

function FragmentRow({ skill, expanded, onToggle }: { skill: ProfileDto["skills"][0]; expanded: boolean; onToggle: () => void }) {
  const { isFa, t } = useLanguage();
  const meta = SKILLS_DICT[skill.id];
  const skillName = isFa ? (meta?.nameFa || skill.name) : (meta?.nameEn || skill.name);
  const safeBehavior = isFa ? (meta?.safeBehaviorFa || skill.safeBehavior) : (meta?.safeBehaviorEn || skill.safeBehavior);

  return (
    <>
      <tr onClick={onToggle} style={{ cursor: "pointer" }} className={expanded ? "row-expanded" : ""}>
        <td>
          <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
            <span style={{ fontWeight: 700, fontSize: "0.95rem", color: "var(--ink)" }}>
              {skillName} {expanded ? "▴" : "▾"}
            </span>
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              {meta?.controlCode && (
                <span className="grc-tag grc-badge-indigo" style={{ fontSize: "0.68rem", padding: "1px 5px", borderRadius: 4 }}>
                  {meta.controlCode}
                </span>
              )}
              {meta?.nistRef && (
                <span className="xsmall muted" style={{ fontSize: "0.72rem" }}>
                  {meta.nistRef}
                </span>
              )}
            </div>
          </div>
        </td>
        <td>
          <LevelMeter level={skill.level} compact />
        </td>
        <td>
          <TrendBadge trend={skill.trend} />
        </td>
        <td>
          {skill.history.length > 0 ? (
            <LevelHistory history={skill.history} />
          ) : (
            <span className="xsmall muted">{t("تاریخچه پس از چند بار ارزیابی", "History after a few sessions")}</span>
          )}
        </td>
        <td className="small" style={{ color: "var(--ink-muted)" }}>
          {skill.lastAssessedAt ? relativeDays(skill.lastAssessedAt) : "—"}
        </td>
      </tr>
      {expanded && (
        <tr className="row-details">
          <td colSpan={5} style={{ background: "var(--surface-2)", padding: 14 }}>
            <div className="stack" style={{ gap: 8 }}>
              <div>
                <strong style={{ color: "var(--accent)" }}>{t("رفتار امن مورد انتظار: ", "Expected Safe Behavior: ")}</strong>
                <span>{safeBehavior}</span>
              </div>
              <div>
                <strong style={{ color: "var(--accent)" }}>{t("دلیل ارزیابی این سطح: ", "Assessment Rationale: ")}</strong>
                <span>{cleanExplanationBilingual(skill.explanation, isFa)}</span>
              </div>
              <div className="xsmall muted" style={{ marginTop: 2 }}>
                {t("میزان قطعیت داده‌های ارزیابی (Confidence): ", "Assessment Confidence: ")}
                {skill.confidence === "high"
                  ? t("بالا (داده‌های آماری مکفی)", "High (Sufficient evidence)")
                  : skill.confidence === "medium"
                  ? t("متوسط", "Medium")
                  : t("مقدماتی (شواهد اولیه)", "Preliminary")}
              </div>
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

// ---------------------------------------------------------------- History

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
  const { isFa, t } = useLanguage();
  const taxonomy = useTaxonomy();
  const history = useQuery({ queryKey: ["history"], queryFn: () => get<HistoryDto>("/learner/history") });
  if (history.isLoading) return <Loading label={t("در حال دریافت تاریخچه تمرینات...", "Loading practice history...")} />;
  if (history.error) return <ErrorNotice error={history.error} />;
  const sessions = history.data!.sessions;

  return (
    <div className={isFa ? "rtl" : "ltr"} style={{ direction: isFa ? "rtl" : "ltr", textAlign: isFa ? "right" : "left" }}>
      <PageHeader
        eyebrow={t("سوابق و فعالیت‌ها", "Activity & Records")}
        title={t("تاریخچه تمرین‌ها و شبیه‌سازی‌ها", "Practice & Simulation History")}
        description={t(
          "فهرست تمامی سناریوهایی که آغاز کرده‌اید، به همراه نسخه و نتیجه تصمیمات امنیتی اتخاذ شده.",
          "Complete log of all scenarios you have undertaken, along with versions and security outcome classifications."
        )}
      />
      <Card className="flush glass-card">
        {sessions.length === 0 ? (
          <Empty>{t("هنوز هیچ سناریویی ثبت نشده است.", "No practice sessions recorded yet.")}</Empty>
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th style={{ width: "38%" }}>{t("عنوان سناریو و شناسه", "Scenario Title & Key")}</th>
                  <th style={{ width: "22%" }}>{t("موضوع / حوزه امنیتی", "Domain / Topic")}</th>
                  <th style={{ width: "16%" }}>{t("نحوه تخصیص", "Origin")}</th>
                  <th style={{ width: "12%" }}>{t("تاریخ اجرا", "Date")}</th>
                  <th style={{ width: "12%", textAlign: "center" }}>{t("نتیجه ارزیابی", "Outcome")}</th>
                </tr>
              </thead>
              <tbody>
                {sessions.map((s) => {
                  const meta = SCENARIOS_DICT[s.key];
                  const displayTitle = taxonomy.scenarioTitle(s.key, s.title);
                  const domainKey = s.key.split("-")[0]?.toLowerCase() || "";
                  const displayDomain = taxonomy.domainName(domainKey);

                  return (
                    <tr key={s.sessionId}>
                      <td>
                        <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                          {s.status === "completed" ? (
                            <Link to={`/practice/${s.sessionId}/debrief`} style={{ fontWeight: 700, fontSize: "0.95rem", color: "var(--accent)" }}>
                              {displayTitle}
                            </Link>
                          ) : s.status === "in_progress" ? (
                            <Link to={`/practice/${s.sessionId}`} style={{ fontWeight: 700, fontSize: "0.95rem", color: "#d97706" }}>
                              {displayTitle}
                            </Link>
                          ) : (
                            <span style={{ fontWeight: 700, fontSize: "0.95rem" }}>{displayTitle}</span>
                          )}
                          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                            <span className="xsmall muted mono">{s.key} v{s.version}</span>
                            {meta?.controlCode && (
                              <span className="grc-tag grc-badge-indigo" style={{ fontSize: "0.68rem", padding: "1px 5px", borderRadius: 4 }}>
                                {meta.controlCode}
                              </span>
                            )}
                          </div>
                        </div>
                      </td>
                      <td>
                        <span className="grc-tag grc-badge-teal" style={{ fontSize: "0.78rem" }}>
                          {displayDomain}
                        </span>
                      </td>
                      <td className="small" style={{ color: "var(--ink-2)" }}>
                        {isFa
                          ? ({ recommended: "توصیه هوشمند", campaign: "کمپین سازمانی", library: "انتخاب از بانک سناریوها", preview: "پیش‌نمایش استودیو" }[s.origin] || s.origin)
                          : ({ recommended: "Smart Recommendation", campaign: "Campaign Assignment", library: "Self-Selected Library", preview: "Studio Preview" }[s.origin] || s.origin)}
                      </td>
                      <td className="small" style={{ color: "var(--ink-muted)" }}>
                        {date(s.startedAt)}
                      </td>
                      <td style={{ textAlign: "center" }}>
                        {s.status === "completed" ? (
                          <OutcomeBadge outcome={s.outcome} />
                        ) : (
                          <span className="badge warning">
                            {isFa ? (s.status === "in_progress" ? "در حال انجام" : "ناتمام") : (s.status === "in_progress" ? "In Progress" : "Incomplete")}
                          </span>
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

// ---------------------------------------------------------------- Library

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
  const { isFa, t } = useLanguage();
  const taxonomy = useTaxonomy();
  const navigate = useNavigate();
  const library = useQuery({ queryKey: ["library"], queryFn: () => get<LibraryDto>("/learner/library") });
  const [domain, setDomain] = useState("");
  const start = useMutation({
    mutationFn: (key: string) => post<{ sessionId: string }>("/sessions", { scenarioKey: key }),
    onSuccess: (d) => navigate(`/practice/${d.sessionId}`),
  });

  const domains = useMemo(() => {
    const list = library.data?.scenarios ?? [];
    const map = new Map<string, string>();
    for (const s of list) {
      if (!map.has(s.domain)) {
        map.set(s.domain, s.domainName);
      }
    }
    return [...map.entries()];
  }, [library.data]);

  if (library.isLoading) return <Loading label={t("در حال دریافت بانک سناریوها...", "Loading scenario library...")} />;
  if (library.error) return <ErrorNotice error={library.error} />;
  const items = (library.data?.scenarios ?? []).filter((s) => !domain || s.domain === domain);

  return (
    <div className={isFa ? "rtl" : "ltr"} style={{ direction: isFa ? "rtl" : "ltr", textAlign: isFa ? "right" : "left" }}>
      <PageHeader
        eyebrow={t("بانک محتوا و تمرین", "Scenario Catalog")}
        title={t("بانک جامع سناریوهای شبیه‌سازی امنیت سایبری", "Cybersecurity Practice Scenarios")}
        description={t(
          "شبیه‌سازی‌های تعاملی تهدیدات مبتنی بر چارچوب‌های NIST SP 800-50r1 و SANS. می‌توانید هر سناریو را به صورت اختیاری تمرین و مهارت‌های خود را ارزیابی کنید.",
          "Interactive threat simulations aligned with NIST SP 800-50r1 and SANS. Practice scenarios at your own pace to assess and build your security habits."
        )}
        actions={
          <select className="input" value={domain} onChange={(e) => setDomain(e.target.value)} aria-label={t("فیلتر بر اساس حوزه", "Filter by domain")} style={{ minWidth: 220 }}>
            <option value="">{t(`همه حوزه‌های امنیتی (${items.length} سناریو)`, `All Security Domains (${items.length} Scenarios)`)}</option>
            {domains.map(([id]) => (
              <option key={id} value={id}>
                {taxonomy.domainName(id)}
              </option>
            ))}
          </select>
        }
      />
      {start.error ? <ErrorNotice error={start.error} /> : null}

      <div className="grid three">
        {items.map((s) => {
          const meta = SCENARIOS_DICT[s.key];
          const displayTitle = taxonomy.scenarioTitle(s.key, s.title);
          const displaySummary = taxonomy.scenarioSummary(s.key, s.summary);
          const displayDomain = taxonomy.domainName(s.domain);

          return (
            <section key={s.key} className="glass-card stack" style={{ gap: 12, padding: 20 }}>
              <div className="row between xsmall muted" style={{ alignItems: "center" }}>
                <span className="grc-tag grc-badge-teal" style={{ fontSize: "0.75rem" }}>
                  {displayDomain}
                </span>
                <span style={{ fontSize: "0.8rem" }}>⏱️ {t(`حدود ${s.estimatedMinutes} دقیقه`, `~${s.estimatedMinutes} min`)}</span>
              </div>

              <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 4 }}>
                <h2 style={{ fontSize: "1.1rem", fontWeight: 700, margin: 0 }}>
                  {displayTitle}
                </h2>
                {meta?.controlCode && (
                  <span className="grc-tag grc-badge-indigo" style={{ fontSize: "0.7rem", padding: "1px 6px" }}>
                    {meta.controlCode}
                  </span>
                )}
              </div>

              <p className="small secondary" style={{ flex: 1, lineHeight: 1.6, color: "var(--ink-2)" }}>
                {displaySummary}
              </p>

              {s.skills.length > 0 && (
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  {s.skills.slice(0, 2).map((sk) => (
                    <span key={sk.id} className="xsmall" style={{ background: "var(--surface-2)", padding: "2px 8px", borderRadius: 6, color: "var(--ink-muted)" }}>
                      🎯 {taxonomy.skillName(sk.id)}
                    </span>
                  ))}
                </div>
              )}

              <div className="row between" style={{ alignItems: "center", borderTop: "1px solid var(--border)", paddingTop: 10 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  <span style={{ fontSize: "0.75rem", color: "var(--ink-muted)" }}>{t("سطح چالش:", "Challenge:")}</span>
                  <ChallengeDots level={s.challengeLevel} />
                </div>
                <button className="btn primary small" onClick={() => start.mutate(s.key)} disabled={start.isPending} style={{ fontWeight: 700 }}>
                  {start.isPending ? "..." : t("شروع تمرین", "Start Practice")}
                </button>
              </div>

              <div style={{ fontSize: "0.72rem", color: "var(--ink-muted)" }}>
                {s.completions > 0
                  ? (isFa ? `تکمیل شده ${s.completions} بار · آخرین بار: ${relativeDays(s.lastCompletedAt)}` : `Completed ${s.completions} times · Last: ${relativeDays(s.lastCompletedAt)}`)
                  : t("هنوز اجرا نشده", "Not attempted yet")}
              </div>
            </section>
          );
        })}
      </div>
      <p className="xsmall muted" style={{ marginTop: 20 }}>
        {t(
          "تذکر: ارزیابی سطح مهارت شما صرفاً بر مبنای درستی تصمیمات اتخاذ شده محاسبه می‌شود، نه تعداد دفعات تکرار سناریو.",
          "Note: Skill mastery reflects the quality of decisions made, not repetitions."
        )}
      </p>
    </div>
  );
}

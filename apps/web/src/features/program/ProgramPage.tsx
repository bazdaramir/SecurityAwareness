import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { get } from "../../api/client";
import { Card, ErrorNotice, Loading, PageHeader, Suppressed } from "../../components/ui";
import { num, pct } from "../../lib/format";
import { useLanguage } from "../../lib/i18n";
import { useTaxonomy } from "../../lib/taxonomy";
import type { BehaviorFull, Change, ReportMeta, SkillDist, Suppressible, Theme, TrendPoint } from "./reportTypes";
import { BehaviorTrend, ChangeCard, MetaLine, PERIODS_EN, PERIODS_FA, periodQuery, RateTile, SkillDistributionCard, ThemesCard } from "./shared";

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

const ROLE_NAMES_FA: Record<string, string> = {
  "Software Engineer": "مهندس نرم‌افزار / توسعه‌دهنده",
  "Finance Specialist": "کارشناس امور مالی و حسابداری",
  "HR Specialist": "کارشناس منابع انسانی",
  "Sales Representative": "کارشناس فروش و بازاریابی",
  "Customer Support": "پشتیبانی مشتریان و عملیات",
  "Executive": "مدیر ارشد سازمانی",
  "IT Administrator": "راهبر فناوری اطلاعات و سیستم‌ها",
};

export function ProgramPage() {
  const { isFa, t } = useLanguage();
  const taxonomy = useTaxonomy();
  const [period, setPeriod] = useState("180");
  const [filters, setFilters] = useState({ departmentId: "", jobRole: "", domain: "", scenarioKey: "", campaignId: "" });
  const periods = isFa ? PERIODS_FA : PERIODS_EN;
  const query = { ...periodQuery(period), ...Object.fromEntries(Object.entries(filters).filter(([, v]) => v)) };
  const report = useQuery({ queryKey: ["program", query], queryFn: () => get<ProgramReport>("/reports/program", query), placeholderData: (prev) => prev });

  if (report.isLoading && !report.data) return <Loading label={t("در حال بارگذاری نمای کلی شاخص‌ها...", "Loading program metrics overview...")} />;
  if (report.error) return <ErrorNotice error={report.error} />;
  const r = report.data!;
  const set = (key: keyof typeof filters) => (e: React.ChangeEvent<HTMLSelectElement>) => setFilters((f) => ({ ...f, [key]: e.target.value }));

  return (
    <div className={isFa ? "rtl" : "ltr"} style={{ direction: isFa ? "rtl" : "ltr", textAlign: isFa ? "right" : "left" }}>
      <PageHeader
        eyebrow={t("شاخص‌های ارزیابی برنامه", "Program Evaluation")}
        title={t("نمای کلی اثربخشی و شاخص‌های برنامه آگاهی‌بخشی", "Program Effectiveness & Metrics Overview")}
        description={t(
          "آیا برنامه آموزشی رفتار امنیتی کارکنان را تغییر می‌دهد؟ معیارها در لایه‌های مستقل تفکیک شده‌اند — تکمیل دوره‌ها به‌تنهایی هرگز به منزله اثربخشی تلقی نمی‌شود.",
          "Does training measurably improve behavior? Measures are separated into independent layers — completion alone is never proof of effectiveness."
        )}
      />

      <div className="card filters glass-card" role="search" aria-label="Filters" style={{ marginBottom: 16 }}>
        <label className="field">
          {t("بازه زمانی", "Time Period")}
          <select className="input" value={period} onChange={(e) => setPeriod(e.target.value)}>
            {periods.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          {t("دپارتمان / واحد سازمانی", "Department")}
          <select className="input" value={filters.departmentId} onChange={set("departmentId")}>
            <option value="">{t("همه دپارتمان‌ها", "All Departments")}</option>
            {r.filters.departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          {t("نقش شغلی", "Job Role")}
          <select className="input" value={filters.jobRole} onChange={set("jobRole")}>
            <option value="">{t("همه نقش‌ها", "All Roles")}</option>
            {r.filters.jobRoles.map((j) => (
              <option key={j} value={j}>{isFa ? (ROLE_NAMES_FA[j] || j) : j}</option>
            ))}
          </select>
        </label>
        <label className="field">
          {t("موضوع / حوزه", "Domain / Topic")}
          <select className="input" value={filters.domain} onChange={set("domain")}>
            <option value="">{t("همه موضوعات", "All Domains")}</option>
            {r.filters.domains.map((d) => (
              <option key={d.id} value={d.id}>
                {taxonomy.domainName(d.id)}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          {t("سناریو", "Scenario")}
          <select className="input" value={filters.scenarioKey} onChange={set("scenarioKey")}>
            <option value="">{t("همه سناریوها", "All Scenarios")}</option>
            {r.filters.scenarios.map((s) => (
              <option key={s.key} value={s.key}>
                {`${s.key} - ${taxonomy.scenarioTitle(s.key, s.title)}`}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          {t("کمپین آموزشی", "Campaign")}
          <select className="input" value={filters.campaignId} onChange={set("campaignId")}>
            <option value="">{t("همه کمپین‌ها", "All Campaigns")}</option>
            {r.filters.campaigns.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        {report.isFetching && <span className="spinner" aria-label="Updating..." />}
      </div>
      <MetaLine meta={r} />

      <section className="stack" aria-labelledby="behavior-h" style={{ marginTop: 20 }}>
        <h2 id="behavior-h" style={{ fontSize: "1.25rem", fontWeight: 700, margin: "0 0 12px 0", display: "flex", alignItems: "baseline", gap: 8 }}>
          {t("رفتار واقعی فراگیران", "Observed Learner Behavior")} <span className="small muted" style={{ fontSize: "0.85rem", fontWeight: 400 }}>{t("— تصمیمات واقعی در شبیه‌سازی‌ها", "— Real decisions made in simulations")}</span>
        </h2>
        {r.behavior.suppressed ? (
          <Card className="glass-card">
            <Suppressed reason={r.behavior.reason} />
          </Card>
        ) : (
          <>
            <div className="grid four">
              <RateTile label={t("تصمیمات کاملاً امن", "Safe Decision Rate")} value={r.behavior.safeDecisionRate} previous={r.behavior.previousPeriod?.safeDecisionRate ?? null} higherIsBetter hint={`${num(r.behavior.decisions)} ${t("تصمیم ثبت‌شده", "decisions")}`} />
              <RateTile label={t("گزارش‌دهی سریع تهدید", "Threat Reporting Rate")} value={r.behavior.reportRate.rate} previous={r.behavior.previousPeriod?.reportRate ?? null} higherIsBetter hint={`${num(r.behavior.reportRate.sessions)} ${t("از", "of")} ${num(r.behavior.reportRate.opportunities)} ${t("سناریو", "scenarios")}`} />
              <RateTile label={t("کلیک روی لینک/پیوست مشکوک", "Click / Action Rate")} value={r.behavior.clickRate.rate} previous={r.behavior.previousPeriod?.clickRate ?? null} higherIsBetter={false} hint={`${num(r.behavior.clickRate.sessions)} ${t("از", "of")} ${num(r.behavior.clickRate.opportunities)} ${t("سناریو", "scenarios")}`} />
              <RateTile label={t("افشای گذرواژه / کد MFA", "Credential Disclosure Rate")} value={r.behavior.disclosureRate.rate} previous={r.behavior.previousPeriod?.disclosureRate ?? null} higherIsBetter={false} hint={`${num(r.behavior.disclosureRate.sessions)} ${t("از", "of")} ${num(r.behavior.disclosureRate.opportunities)} ${t("سناریو", "scenarios")}`} />
            </div>
            <div className="grid four" style={{ marginTop: 12 }}>
              <RateTile label={t("تایید از کانال مستقل", "Independent Verification Rate")} value={r.behavior.verificationRate.rate} higherIsBetter hint={`${num(r.behavior.verificationRate.sessions)} ${t("از", "of")} ${num(r.behavior.verificationRate.opportunities)} ${t("سناریو", "scenarios")}`} />
              <RateTile label={t("بررسی جزئیات قبل از تصمیم‌گیری", "Pre-Decision Inspection Rate")} value={r.behavior.inspectedBeforeDecidingRate} higherIsBetter hint={t("بازبینی آدرس دامنه و فرستنده", "Sender & link destination inspection")} />
              <div className="card stat glass-card">
                <span className="label" style={{ fontWeight: 600 }}>{t("میانه زمان تا تصمیم گزارش‌دهی", "Median Time to Report")}</span>
                <span className="value" style={{ fontWeight: 800, color: "var(--ink)" }}>{r.behavior.medianSecondsToReportDecision === null ? "—" : `${r.behavior.medianSecondsToReportDecision} ${t("ثانیه", "s")}`}</span>
                <span className="xsmall muted">{t("سرعت واکنش در شبیه‌سازی‌ها", "Response speed in simulations")}</span>
              </div>
              <div className="card stat glass-card">
                <span className="label" style={{ fontWeight: 600 }}>{t("کاربران با خطای رفتاری تکرارشونده", "Learners with Repeated Error Patterns")}</span>
                <span className="value" style={{ fontWeight: 800, color: "var(--danger)" }}>{num(r.behavior.learnersWithRepeatedErrorPattern)} {t("نفر", "learners")}</span>
                <span className="xsmall muted">{t("۲+ تصمیم پرخطر تحت یک محرک فریبکاری", "2+ unsafe decisions under same cue")}</span>
              </div>
            </div>
          </>
        )}
      </section>

      <div className="grid two" style={{ marginTop: 24 }}>
        <BehaviorTrend trend={r.trend} title={t("روند تغییرات رفتاری در طول زمان", "Behavior Trend Over Time")} />
        <ThemesCard themes={r.themes} title={t("الگوهای آسیب‌پذیری رفتاری و محرک‌های روانی", "Vulnerability Patterns & Psychological Cues")} />
      </div>

      <section className="stack" aria-labelledby="skills-h" style={{ marginTop: 24 }}>
        <h2 id="skills-h" style={{ fontSize: "1.25rem", fontWeight: 700, margin: "0 0 12px 0", display: "flex", alignItems: "baseline", gap: 8 }}>
          {t("ارزیابی مهارت‌ها و قابلیت‌ها", "Assessed Competencies")} <span className="small muted" style={{ fontSize: "0.85rem", fontWeight: 400 }}>{t("— نتایج برآمده از شواهد تصمیم‌گیری", "— Evidence-backed skill mastery")}</span>
        </h2>
        <div className="grid two">
          <SkillDistributionCard skills={r.skills.distribution} freshness={r.skills.freshness} title={t("توزیع سطوح مهارت در بین کل کارکنان", "Skill Level Distribution Across Learners")} />
          <ChangeCard change={r.skills.change} />
        </div>
      </section>

      <div className="grid two" style={{ marginTop: 24 }}>
        <Card title={t("عملکرد به تفکیک حوزه و موضوع امنیتی", "Performance by Security Domain")} subtitle={t("نرخ تصمیمات امن در برابر پرخطر در موضوعات ده‌گانه:", "Safe vs unsafe decision rates by domain:")} className="flush glass-card">
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th style={{ width: "42%" }}>{t("موضوع / حوزه امنیتی", "Security Domain")}</th>
                  <th className="num" style={{ width: "20%" }}>{t("سناریوهای انجام‌شده", "Sessions")}</th>
                  <th className="num" style={{ width: "19%", color: "#0d9488" }}>{t("تصمیمات امن", "Safe Rate")}</th>
                  <th className="num" style={{ width: "19%", color: "var(--danger)" }}>{t("تصمیمات پرخطر", "Unsafe Rate")}</th>
                </tr>
              </thead>
              <tbody>
                {r.domains.map((d) => (
                  <tr key={d.domain}>
                    <td style={{ fontWeight: 600 }}>{taxonomy.domainName(d.domain)}</td>
                    {d.suppressed ? (
                      <td colSpan={3} className="xsmall muted" style={{ textAlign: "center" }}>
                        {t("مخفی شده جهت حفظ حریم خصوصی", "Suppressed for privacy")}
                      </td>
                    ) : (
                      <>
                        <td className="num">{num(d.sessions)}</td>
                        <td className="num" style={{ fontWeight: 700, color: "#0d9488" }}>{pct(d.safeDecisionRate)}</td>
                        <td className="num" style={{ fontWeight: 700, color: (d.unsafeDecisionRate ?? 0) > 0.2 ? "var(--danger)" : "var(--ink-muted)" }}>{pct(d.unsafeDecisionRate)}</td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        <Card title={t("عملکرد به تفکیک دپارتمان و واحد سازمانی", "Performance by Department")} subtitle={t("رفتار امن و گزارش‌دهی کارکنان در بخش‌های مختلف:", "Safe behavior and reporting rates by business unit:")} className="flush glass-card">
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th style={{ width: "42%" }}>{t("دپارتمان / واحد", "Department")}</th>
                  <th className="num" style={{ width: "20%" }}>{t("فراگیران فعال", "Active Learners")}</th>
                  <th className="num" style={{ width: "19%", color: "#0d9488" }}>{t("تصمیمات امن", "Safe Rate")}</th>
                  <th className="num" style={{ width: "19%", color: "var(--accent)" }}>{t("گزارش‌دهی تهدید", "Report Rate")}</th>
                </tr>
              </thead>
              <tbody>
                {r.departments.map((d) => (
                  <tr key={d.departmentId ?? "none"}>
                    <td style={{ fontWeight: 600 }}>{d.name}</td>
                    {d.suppressed ? (
                      <td colSpan={3} className="xsmall muted" style={{ textAlign: "center" }}>
                        {t("مخفی شده جهت حفظ حریم خصوصی", "Suppressed for privacy")}
                      </td>
                    ) : (
                      <>
                        <td className="num">{num(d.learners)} {t("نفر", "")}</td>
                        <td className="num" style={{ fontWeight: 700, color: "#0d9488" }}>{pct(d.safeDecisionRate)}</td>
                        <td className="num" style={{ fontWeight: 700, color: "var(--accent)" }}>{pct(d.reportRate)}</td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>

      <div className="grid two" style={{ marginTop: 24, marginBottom: 32 }}>
        <Card title={t("شاخص‌های تعامل و مشارکت (Engagement)", "Engagement Metrics")} subtitle={t("میزان تعامل اختیاری با محتوا (معیار کمکی، نه اثبات اثربخشی)", "Voluntary engagement indicators")} className="glass-card">
          <dl className="kv">
            <dt>{t("مطالعه بازخورد و تحلیل آموزشی", "Feedback Review Rate")}</dt>
            <dd>{pct(r.engagement.feedbackViewRate)} {t("از تصمیمات", "of decisions")}</dd>
            <dt>{t("میانگین سناریو به ازای هر کاربر", "Average Scenarios per Learner")}</dt>
            <dd>{r.engagement.sessionsPerParticipant ?? "—"} {t("سناریو", "scenarios")}</dd>
            <dt>{t("مشاهده بخش «چرا این سناریو؟»", "Why-Recommended Views")}</dt>
            <dd>{num(r.engagement.recommendationExplanationViews)} {t("بار", "times")}</dd>
            <dt>{t("مطالعه یادآورها و نکات بازآموزی", "Micro-Training Views")}</dt>
            <dd>{num(r.engagement.trainingViews)} {t("بار", "times")}</dd>
          </dl>
        </Card>

        <Card title={t("شاخص‌های فرایند و تکمیل (Process)", "Process & Completion Metrics")} subtitle={t("نرخ مشارکت و پایان سناریوها — شرط لازم اما ناکافی برای امنیت", "Participation & completion rates — necessary but not sufficient")} className="glass-card">
          <dl className="kv">
            <dt>{t("کل فراگیران هدف برنامه", "Total Target Learners")}</dt>
            <dd>{num(r.process.activeLearners)} {t("نفر", "learners")}</dd>
            <dt>{t("تعداد افراد مشارکت‌کننده", "Active Participants")}</dt>
            <dd>
              {num(r.process.participants)} {t("نفر", "learners")} ({pct(r.process.participationRate)})
            </dd>
            <dt>{t("سناریوهای آغازشده", "Scenarios Started")}</dt>
            <dd>{num(r.process.sessionsStarted)} {t("سناریو", "sessions")}</dd>
            <dt>{t("نرخ تکمیل سناریوها", "Completion Rate")}</dt>
            <dd>{pct(r.process.completionRate)}</dd>
            <dt>{t("نرخ انصراف و نیمه‌کاره رها کردن", "Abandonment Rate")}</dt>
            <dd>{pct(r.process.abandonmentRate)}</dd>
            <dt>{t("دوره‌های بازآموزی تکمیل‌شده", "Trainings Completed")}</dt>
            <dd>{num(r.process.trainingCompletions)} {t("دوره", "modules")}</dd>
          </dl>
        </Card>
      </div>
    </div>
  );
}

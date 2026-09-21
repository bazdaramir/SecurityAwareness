import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { get } from "../../api/client";
import { LineChart, monthLabels } from "../../components/charts";
import { Card, ErrorNotice, Loading, PageHeader, Suppressed } from "../../components/ui";
import { date, num, pct, titleCase } from "../../lib/format";
import { useLanguage } from "../../lib/i18n";
import type { Change, Rates, ReportMeta, SkillDist, Suppressible, Theme, TrendPoint } from "../program/reportTypes";
import { BehaviorTrend, ChangeCard, Delta, MetaLine, PERIODS_EN, PERIODS_FA, periodQuery, SkillDistributionCard, ThemesCard } from "../program/shared";

interface Maturity {
  stage: number;
  stageName: string;
  notes: string;
  assessedAt: string;
  assessedBy: string;
}

interface LeadershipReport extends ReportMeta {
  indicators: Suppressible<{ current: Rates; previous: Rates | null }>;
  participation: { participationRate: number | null; completionRate: number | null; participants: number; activeLearners: number };
  themes: Theme[];
  skillGaps: Array<Extract<SkillDist, { suppressed: false }>>;
  skillStateFreshness: { oldestComputedAt: string | null; newestComputedAt: string | null };
  change: Change;
  remediation: Suppressible<{ learners: number; reassessments: number; secureHandlingRate: number | null }>;
  trend: TrendPoint[];
  outcomeIndicators: Array<{ month: string; indicator: string; value: number; source: string; notes: string }>;
  maturity: Maturity | null;
}

const OPERATIONAL_INDICATORS_FA: Record<string, string> = {
  reported_phishing_emails: "ایمیل‌های فیشینگ گزارش‌شده به SOC",
  confirmed_credential_leaks: "افشای قطعی اعتبارنامه‌ها",
  security_incidents_caused_by_human: "حوادث امنیتی ناشی از خطای انسانی",
  malware_infections: "آلودگی‌های بدافزاری مهارشده",
  mfa_bypass_attempts: "تلاش‌های دور زدن احراز هویت دومرحله‌ای",
};

export function LeadershipPage() {
  const [period, setPeriod] = useState("90");
  const { isFa, t } = useLanguage();
  const periods = isFa ? PERIODS_FA : PERIODS_EN;
  const report = useQuery({ queryKey: ["leadership", period], queryFn: () => get<LeadershipReport>("/reports/leadership", periodQuery(period)) });
  if (report.isLoading) return <Loading label={t("در حال دریافت گزارش ریسک انسانی مدیران ارشد...", "Loading executive leadership report...")} />;
  if (report.error) return <ErrorNotice error={report.error} />;
  const r = report.data!;
  const months = [...new Set(r.outcomeIndicators.map((i) => i.month))].sort();
  const indicatorIds = [...new Set(r.outcomeIndicators.map((i) => i.indicator))];

  return (
    <div className={isFa ? "rtl" : "ltr"} style={{ direction: isFa ? "rtl" : "ltr", textAlign: isFa ? "right" : "left" }}>
      <PageHeader
        eyebrow={t("داشبورد راهبری و مدیریت ارشد", "Governance & Leadership")}
        title={t("ریسک عامل انسانی در امنیت سایبری (Human Risk)", "Human Risk Overview")}
        description={t(
          "شاخص‌های سطح کلان سازمان از رفتارهای امنیتی کارکنان، محرک‌های روان‌شناختی موثر بر آن‌ها و ارزیابی میزان اثربخشی برنامه‌های توانمندسازی.",
          "Organization-wide behavioral indicators, psychological deception vulnerability themes, and capability progression."
        )}
        actions={
          <select className="input" value={period} onChange={(e) => setPeriod(e.target.value)} aria-label={t("بازه زمانی", "Time period")}>
            {periods.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        }
      />
      <MetaLine meta={r} />

      {r.indicators.suppressed ? (
        <Card className="glass-card">
          <Suppressed reason={r.indicators.reason} />
        </Card>
      ) : (
        <div className="grid four">
          {(
            [
              [t("تصمیمات کاملاً امن", "Safe Decisions"), "safeDecisionRate", true, t("درصد انتخاب کم‌ریسک‌ترین مسیر", "Safest path selected")],
              [t("گزارش‌دهی سریع تهدید", "Report Rate"), "reportRate", true, t("اطلاع‌رسانی بلادرنگ به تیم امنیت", "Reported to SOC")],
              [t("کلیک روی پیوند/پیوست مشکوک", "Click Rate"), "clickRate", false, t("نرخ تعامل ناایمن با تله‌ها", "Interacted with lure")],
              [t("افشای گذرواژه یا کد MFA", "Disclosure Rate"), "disclosureRate", false, t("ارائه اطلاعات محرمانه در فرم جعلی", "Disclosed credentials or MFA")],
            ] as const
          ).map(([label, key, higher, hint]) => {
            const indicators = r.indicators as Extract<LeadershipReport["indicators"], { suppressed: false }>;
            return (
              <div key={key} className="card stat glass-card">
                <span className="label" style={{ fontWeight: 600 }}>{label}</span>
                <span className="value" style={{ fontWeight: 800, color: "var(--ink)" }}>{pct(indicators.current[key])}</span>
                <Delta current={indicators.current[key]} previous={indicators.previous?.[key] ?? null} higherIsBetter={higher} />
                <span className="xsmall muted" style={{ marginTop: 4 }}>{hint}</span>
              </div>
            );
          })}
        </div>
      )}

      <div className="grid two" style={{ marginTop: 24 }}>
        <BehaviorTrend trend={r.trend} title={t("روند رفتار امنیتی کل سازمان در طول زمان", "Organization Behavior Trend")} />
        <ThemesCard themes={r.themes} title={t("اصلی‌ترین تکنیک‌ها و محرک‌های ریسک انسانی", "Top Vulnerability Themes & Cues")} />
      </div>

      <div className="grid two" style={{ marginTop: 24 }}>
        <SkillDistributionCard skills={r.skillGaps} freshness={r.skillStateFreshness} title={t("بزرگ‌ترین شکاف‌های مهارتی سازمان (Skill Gaps)", "Key Skill Gaps")} />
        <div className="stack" style={{ gap: 16 }}>
          <ChangeCard change={r.change} />
          <Card title={t("اثربخشی بازآموزی و ارزیابی مجدد هدفمند", "Targeted Remediation")} subtitle={t("سنجش مجدد مهارت پس از تصمیمات پرخطر اولیه فراگیران:", "Reassessment outcomes after initial unsafe decisions:")} className="glass-card">
            {r.remediation.suppressed ? (
              <Suppressed reason={r.remediation.reason} />
            ) : (
              <div className="stack tight">
                <p style={{ margin: 0 }}>
                  <strong style={{ fontSize: "1.6rem", color: "#0d9488", fontWeight: 800 }}>{pct(r.remediation.secureHandlingRate)}</strong>{" "}
                  <span className="secondary small">
                    {t(
                      `از مجموع ${num(r.remediation.reassessments)} سناریوی ارزیابی مجدد پیگیری‌شده، با موفقیت و رفتار امن انجام شدند.`,
                      `of ${num(r.remediation.reassessments)} follow-up scenarios were handled securely.`
                    )}
                  </span>
                </p>
                <span className="xsmall muted" style={{ marginTop: 4 }}>
                  {t(
                    `شامل ${num(r.remediation.learners)} فراگیر که پس از خطا در سناریوی اول، در سناریوی جبرانی دوم رفتار ایمن از خود نشان داده‌اند.`,
                    `Across ${num(r.remediation.learners)} learners with observed remediation opportunities.`
                  )}
                </span>
              </div>
            )}
          </Card>
        </div>
      </div>

      <div className="grid two" style={{ marginTop: 24, marginBottom: 32 }}>
        <Card title={t("شاخص‌های عملیاتی و داده‌های واقعی SOC", "SOC & Incident Correlation")} subtitle={t("ثبت‌شده از مرکز عملیات امنیت و حوادث واقعی (همبستگی با آموزش، نه رابطه علّی مستقیم):", "Real-world incident counts (correlation context only):")} className="glass-card">
          {months.length === 0 ? (
            <p className="small muted">{t("هنوز آماری ثبت نشده است. راهبران سیستم می‌توانند شاخص‌های ماهانه مرکز عملیات امنیت را اضافه کنند.", "No SOC metrics recorded yet. Program managers can add operational observations.")}</p>
          ) : (
            <LineChart
              caption={t("روند شاخص‌های عملیاتی ماهانه", "Monthly operational metrics")}
              labels={monthLabels(months)}
              yMax={Math.max(10, ...r.outcomeIndicators.map((i) => i.value)) * 1.1}
              format={(v) => Math.round(v).toLocaleString(isFa ? "fa-IR" : "en-US")}
              series={indicatorIds.slice(0, 3).map((id, i) => ({
                id,
                label: isFa ? (OPERATIONAL_INDICATORS_FA[id] || titleCase(id)) : titleCase(id),
                color: `var(--series-${i + 1})`,
                values: months.map((m) => r.outcomeIndicators.find((x) => x.month === m && x.indicator === id)?.value ?? null),
              }))}
            />
          )}
        </Card>
        <MaturityCard maturity={r.maturity} />
      </div>
    </div>
  );
}

const SANS_STAGES_FA = [
  "فاقد برنامه آگاهی‌بخشی امنیتی (No Security Awareness)",
  "مبتنی بر انطباق و الزامات قانونی (Compliance Focused)",
  "ترویج آگاهی و تغییر رفتار فعال (Promoting Awareness & Behavior Change)",
  "نهادینه‌سازی پایدار و تغییر فرهنگ سازمانی (Long-term Culture Change)",
  "چارچوب جامع مبتنی بر شاخص‌ها و متریک‌ها (Metrics Framework)",
];

const SANS_STAGES_EN = [
  "No Security Awareness Program",
  "Compliance Focused",
  "Promoting Awareness & Behavior Change",
  "Long-Term Culture Change",
  "Metrics Framework",
];

function MaturityCard({ maturity }: { maturity: Maturity | null }) {
  const { isFa, t } = useLanguage();
  const stages = isFa ? SANS_STAGES_FA : SANS_STAGES_EN;

  return (
    <Card title={t("سطح بلوغ برنامه آگاهی‌بخشی", "Program Maturity Model")} subtitle={t("خودارزیابی بر اساس مدل بلوغ ۵ مرحله‌ای SANS Security Awareness (توصیف برنامه، نه افراد):", "Self-assessment against the SANS 5-stage awareness maturity model:")} className="glass-card">
      {!maturity ? (
        <p className="small muted">{t("هنوز ارزیابی بلوغی ثبت نشده است.", "No maturity assessment recorded yet.")}</p>
      ) : (
        <div className="stack" style={{ gap: 14 }}>
          <ol className="stack tight" style={{ margin: 0, paddingInlineStart: 0, listStyle: "none", gap: 8 }}>
            {stages.map((name, i) => (
              <li key={name} className="row" style={{ flexWrap: "nowrap", gap: 10, alignItems: "center" }}>
                <span
                  style={{
                    width: 24,
                    height: 24,
                    borderRadius: "50%",
                    display: "inline-grid",
                    placeItems: "center",
                    fontSize: 12,
                    fontWeight: 700,
                    background: i + 1 <= maturity.stage ? "var(--accent)" : "var(--surface-sunken)",
                    color: i + 1 <= maturity.stage ? "#fff" : "var(--ink-2)",
                    flex: "none",
                  }}
                >
                  {i + 1}
                </span>
                <span className="small" style={{ fontWeight: i + 1 === maturity.stage ? 700 : 400, color: i + 1 === maturity.stage ? "var(--ink)" : "var(--ink-muted)" }}>
                  {name}
                  {i + 1 === maturity.stage ? t(" — سطح فعلی سازمان", " — Current Stage") : ""}
                </span>
              </li>
            ))}
          </ol>
          {maturity.notes && <p className="small secondary" style={{ lineHeight: 1.6, background: "var(--surface-2)", padding: 10, borderRadius: 6 }}>{maturity.notes}</p>}
          <p className="xsmall muted" style={{ margin: 0 }}>
            {t(`ارزیابی شده توسط ${maturity.assessedBy} در تاریخ ${date(maturity.assessedAt)}`, `Assessed by ${maturity.assessedBy} on ${date(maturity.assessedAt)}`)}
          </p>
        </div>
      )}
    </Card>
  );
}

interface ExecutiveReport extends ReportMeta {
  suppressed: boolean;
  kpis: Array<{ label: string; current: number | null; previous: number | null; delta: number | null; direction: string; assessment: string }>;
  themes: Array<{ name: string; unsafeRate: number | null }>;
  impact: Change;
  actions: string[];
  maturity: Maturity | null;
}

const KPI_LABELS_FA: Record<string, string> = {
  "Safe decisions": "تصمیمات امن و صحیح",
  "Report rate": "نرخ گزارش‌دهی سریع تهدید",
  "Click rate": "نرخ کلیک پرخطر",
  "Credential/MFA disclosure": "افشای اعتبارنامه یا کد MFA",
  "Participation": "نرخ مشارکت کارکنان",
};

const THEME_NAMES_FA: Record<string, string> = {
  "Urgency": "فوریت و اضطرار زمانی",
  "Authority": "ادعای اقتدار و دستور مقامات ارشد",
  "Scarcity": "کمیابی و انحصار",
  "Fear": "ترس و تهدید به انسداد حساب",
  "Reward": "پاداش، جایزه یا منفعت مالی",
  "Familiarity": "آشنایی و تشابه نام‌ها",
  "Trust": "اعتماد به نام برندهای معتبر",
  "Social Pressure": "رودربایستی و فشار اجتماعی",
  "Impersonation": "جعل هویت مستقیم همکاران",
  "Curiosity": "کنجکاوی",
  "Helpfulness": "تمایل به کمک به دیگران",
};

function translateAction(action: string, isFa: boolean): string {
  if (!isFa) return action;
  let text = action;
  text = text.replace(/Promote the Report button and reinforce that reporting mistakes is welcomed, not punished\./i, "ترویج و تسهیل دکمه گزارش‌دهی سریع و نهادینه‌سازی این فرهنگ که گزارش اشتباهات مورد استقبال است و جریمه‌ای ندارد.");
  text = text.replace(/Prioritize link- and attachment-verification practice for groups with the highest click rates\./i, "اولویت‌بخشی به تمرینات اعتبارسنجی پیوندها و فایل‌های پیوست برای گروه‌ها و واحدهای با بیشترین نرخ کلیک.");
  text = text.replace(/Reinforce that credentials and MFA codes are never shared, including with "IT"\./i, "تاکید مکرر بر این اصل که گذرواژه‌ها و کدهای یکبار مصرف MFA هرگز نباید با هیچ‌کس حتی پشتیبانی IT به اشتراک گذاشته شوند.");
  text = text.replace(/Focus upcoming campaigns on scenarios involving ([^.]+)\./i, (_, t) => `تمرکز کمپین‌های آتی بر سناریوهای شامل فریبکاری مبتنی بر ${t}.`);
  text = text.replace(/Raise participation: ask managers to encourage regular short practice sessions\./i, "ارتقای مشارکت: درخواست از مدیران واحدها برای تشویق کارکنان به انجام مستمر تمرین‌های کوتاه.");
  text = text.replace(/Maintain current cadence; introduce higher-challenge scenarios to avoid complacency\./i, "حفظ ریتم فعلی تمرینات؛ و معرفی سناریوهای با سطح چالش بالاتر جهت جلوگیری از ساده‌انگاری و عادی‌شدن تهدیدها.");
  return text;
}

export function ExecutivePage() {
  const { isFa, t } = useLanguage();
  const report = useQuery({ queryKey: ["executive"], queryFn: () => get<ExecutiveReport>("/reports/executive", periodQuery("90")) });
  if (report.isLoading) return <Loading label={t("در حال آماده‌سازی گزارش خلاصه مدیریتی CISO...", "Loading executive briefing...")} />;
  if (report.error) return <ErrorNotice error={report.error} />;
  const r = report.data!;

  return (
    <div className={isFa ? "rtl" : "ltr"} style={{ direction: isFa ? "rtl" : "ltr", textAlign: isFa ? "right" : "left" }}>
      <PageHeader
        eyebrow={t("خلاصه مدیریتی هیئت‌مدیره و CISO · ۹۰ روز اخیر", "Executive Briefing · Last 90 Days")}
        title={t("نمای کلان رفتار امنیتی و ریسک انسانی در یک نگاه", "Human Risk at a Glance")}
        description={t(
          "صرفاً در سطح کلان سازمانی؛ هیچ‌گونه داده فردی در این گزارش نمایش داده نمی‌شود و محرمانگی کارکنان کاملاً حفظ گردیده است.",
          "Organization-wide aggregated indicators. No individual employee data is displayed."
        )}
      />
      {r.suppressed ? (
        <Card className="glass-card">
          <Suppressed reason={t("میزان مشارکت در این بازه زمانی برای ارائه گزارش سطح کلان سازمانی هنوز به حدنصاب نرسیده است.", "Cohort activity too small to present executive summary for this period.")} />
        </Card>
      ) : (
        <>
          <div className="grid four">
            {r.kpis.map((k) => (
              <div key={k.label} className="card stat glass-card">
                <span className="label" style={{ fontWeight: 600 }}>{isFa ? (KPI_LABELS_FA[k.label] || k.label) : k.label}</span>
                <span className="value" style={{ fontWeight: 800, color: "var(--ink)" }}>{pct(k.current)}</span>
                <span className={`delta ${k.assessment === "improving" ? "up-good" : k.assessment === "worsening" ? "down-bad" : ""}`}>
                  {k.assessment === "improving"
                    ? t("▲ در حال ارتقا و بهبود", "▲ Improving")
                    : k.assessment === "worsening"
                    ? t("▼ نیازمند توجه و افت", "▼ Needs Attention")
                    : t("بدون تغییر محسوس", "Unchanged")}
                  {k.previous !== null ? ` (${t("دوره قبل", "prior")}: ${pct(k.previous)})` : ""}
                </span>
              </div>
            ))}
          </div>

          <div className="grid three" style={{ marginTop: 24 }}>
            <Card title={t("اصلی‌ترین محورهای ریسک انسانی", "Key Vulnerability Themes")} className="glass-card">
              <ol className="stack tight" style={{ margin: 0, paddingInlineStart: 18, gap: 10 }}>
                {r.themes.map((theme) => (
                  <li key={theme.name}>
                    <strong style={{ color: "var(--ink)" }}>{isFa ? (THEME_NAMES_FA[theme.name] || theme.name) : theme.name}</strong>{" "}
                    <span className="small muted">— {pct(theme.unsafeRate)} {t("تصمیمات در این موقعیت‌ها پرخطر بوده‌اند", "unsafe in these conditions")}</span>
                  </li>
                ))}
              </ol>
            </Card>

            <Card title={t("اثربخشی برنامه آموزشی", "Program Impact")} className="glass-card">
              {r.impact.suppressed ? (
                <Suppressed reason={r.impact.reason} />
              ) : (
                <div className="stack tight">
                  <strong style={{ fontSize: "1.8rem", color: "#0d9488", fontWeight: 800 }}>{pct(r.impact.improvedShare)}</strong>
                  <span className="small secondary" style={{ lineHeight: 1.5 }}>
                    {t(
                      "از مهارت‌های پایش‌شده کارکنان نسبت به اولین ارزیابی رشد و ارتقای ملموس یافته‌اند.",
                      "of tracked employee skills improved from baseline."
                    )}
                  </span>
                </div>
              )}
            </Card>

            <Card title={t("سطح بلوغ برنامه (SANS)", "Maturity Stage (SANS)")} className="glass-card">
              {r.maturity ? (
                <div className="stack tight">
                  <strong style={{ fontSize: "1.3rem", color: "var(--accent)" }}>{t(`مرحله ${r.maturity.stage} از ۵`, `Stage ${r.maturity.stage} of 5`)}</strong>
                  <span className="small secondary" style={{ lineHeight: 1.5 }}>
                    {isFa ? (SANS_STAGES_FA[r.maturity.stage - 1] || r.maturity.stageName) : (SANS_STAGES_EN[r.maturity.stage - 1] || r.maturity.stageName)} ({t(`خودارزیابی‌شده در ${date(r.maturity.assessedAt)}`, `Assessed ${date(r.maturity.assessedAt)}`)})
                  </span>
                </div>
              ) : (
                <p className="small muted">{t("هنوز ارزیابی بلوغ ثبت نشده است.", "No maturity assessment recorded.")}</p>
              )}
            </Card>
          </div>

          <div style={{ marginTop: 24 }}>
            <Card title={t("اقدامات پیشنهادی و تصمیم‌ساز", "Recommended Program Actions")} subtitle={t("پیشنهادات قاعده‌محور سیستم بر مبنای شاخص‌های فوق — جهت بررسی و تصمیم‌گیری مدیریتی:", "Rule-derived suggestions based on observed cohort performance:")} className="glass-card">
              <ul className="stack tight" style={{ margin: 0, paddingInlineStart: 18, gap: 8 }}>
                {r.actions.map((a, idx) => (
                  <li key={idx} style={{ lineHeight: 1.6, fontWeight: 500 }}>
                    {translateAction(a, isFa)}
                  </li>
                ))}
              </ul>
            </Card>
          </div>
        </>
      )}
      <div style={{ marginTop: 16 }}>
        <MetaLine meta={r} />
      </div>
    </div>
  );
}

interface TeamReport extends ReportMeta {
  departments: Array<{ id: string; name: string }>;
  participation: Suppressible<{ activeLearners: number; participationRate: number | null; completionRate: number | null }>;
  behavior: Suppressible<Rates>;
  trend: TrendPoint[];
  themes: Theme[];
  skills: SkillDist[];
  skillStateFreshness: { oldestComputedAt: string | null; newestComputedAt: string | null };
}

export function TeamPage() {
  const [period, setPeriod] = useState("180");
  const [departmentId, setDepartmentId] = useState("");
  const { isFa, t } = useLanguage();
  const periods = isFa ? PERIODS_FA : PERIODS_EN;
  const query = { ...periodQuery(period), departmentId: departmentId || undefined };
  const report = useQuery({ queryKey: ["team", query], queryFn: () => get<TeamReport>("/reports/team", query) });
  if (report.isLoading) return <Loading label={t("در حال دریافت الگوی عملکرد تیم...", "Loading team performance report...")} />;
  if (report.error) return <ErrorNotice error={report.error} />;
  const r = report.data!;

  return (
    <div className={isFa ? "rtl" : "ltr"} style={{ direction: isFa ? "rtl" : "ltr", textAlign: isFa ? "right" : "left" }}>
      <PageHeader
        eyebrow={t("داشبورد مدیران میانی و سرپرستان", "Team Management")}
        title={t("الگوها و شاخص‌های امنیتی تیم", "Team Performance Patterns")}
        description={t(
          "الگوهای گروهی برای پشتیبانی و توانمندسازی تیم شما. نتایج فردی در این بخش در دسترس نیست و گروه‌های کوچک جهت حفظ حریم خصوصی مخفی شده‌اند.",
          "Group-level patterns to support your team. Individual results are not displayed and small cohorts are suppressed."
        )}
        actions={
          <>
            <select className="input" value={departmentId} onChange={(e) => setDepartmentId(e.target.value)} aria-label={t("دپارتمان", "Department")}>
              <option value="">{t("همه دپارتمان‌های من", "All My Departments")}</option>
              {r.departments.map((dept) => (
                <option key={dept.id} value={dept.id}>
                  {dept.name}
                </option>
              ))}
            </select>
            <select className="input" value={period} onChange={(e) => setPeriod(e.target.value)} aria-label={t("بازه زمانی", "Time period")}>
              {periods.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </>
        }
      />
      <MetaLine meta={r} />

      {r.behavior.suppressed ? (
        <Card className="glass-card">
          <Suppressed reason={r.behavior.reason} />
        </Card>
      ) : (
        <div className="grid four">
          <div className="card stat glass-card">
            <span className="label" style={{ fontWeight: 600 }}>{t("نرخ مشارکت فعال", "Active Participation")}</span>
            <span className="value" style={{ fontWeight: 800 }}>{r.participation.suppressed ? "—" : pct(r.participation.participationRate)}</span>
          </div>
          <div className="card stat glass-card">
            <span className="label" style={{ fontWeight: 600 }}>{t("تصمیمات کاملاً امن", "Safe Decisions")}</span>
            <span className="value" style={{ fontWeight: 800, color: "#0d9488" }}>{pct(r.behavior.safeDecisionRate)}</span>
          </div>
          <div className="card stat glass-card">
            <span className="label" style={{ fontWeight: 600 }}>{t("گزارش‌دهی سریع تهدید", "Report Rate")}</span>
            <span className="value" style={{ fontWeight: 800, color: "var(--accent)" }}>{pct(r.behavior.reportRate)}</span>
          </div>
          <div className="card stat glass-card">
            <span className="label" style={{ fontWeight: 600 }}>{t("تایید از کانال مستقل", "Out-of-Band Verification")}</span>
            <span className="value" style={{ fontWeight: 800 }}>{pct(r.behavior.verificationRate)}</span>
          </div>
        </div>
      )}

      <div className="grid two" style={{ marginTop: 24 }}>
        <BehaviorTrend trend={r.trend} title={t("روند رفتار امنیتی تیم در طول زمان", "Team Behavior Trend")} />
        <ThemesCard themes={r.themes} title={t("بخش‌هایی که تیم شما با چالش بیشتری مواجه بوده است", "Areas Where Your Team Encountered Challenges")} />
      </div>

      <div style={{ marginTop: 24 }}>
        <SkillDistributionCard skills={r.skills} freshness={r.skillStateFreshness} title={t("توزیع سطوح مهارت در تیم شما", "Team Skill Level Distribution")} />
      </div>

      <div className="callout small glass-card" style={{ marginTop: 24, borderInlineStart: "4px solid var(--accent)" }}>
        <strong style={{ color: "var(--accent)" }}>{t("💡 راهنمای پشتیبانی از تیم:", "💡 Coaching Tip:")}</strong>
        <p style={{ margin: "4px 0 0 0", lineHeight: 1.6 }}>
          {t(
            "اعضای تیم را به انجام مستمر و کوتاه تمرین‌ها تشویق کنید و فرهنگ استقبال از گزارش سریع اشتباهات را ترویج دهید. همواره پیشرفت و بهبود رفتار را مورد توجه و تقدیر قرار دهید، نه برجسته‌سازی تک‌خطاها.",
            "Encourage regular short practice sessions and reinforce that reporting errors promptly is welcomed. Recognize progress rather than focusing on single mistakes."
          )}
        </p>
      </div>
    </div>
  );
}

import type { ReactNode } from "react";
import { LevelDistribution, LineChart, monthLabels } from "../../components/charts";
import { Card, Suppressed } from "../../components/ui";
import { date, pct, relativeDays } from "../../lib/format";
import { useLanguage } from "../../lib/i18n";
import type { Change, ReportMeta, SkillDist, Theme, TrendPoint } from "./reportTypes";

export const PERIODS_FA = [
  { id: "30", label: "۳۰ روز اخیر" },
  { id: "90", label: "۹۰ روز اخیر (۳ ماه)" },
  { id: "180", label: "۶ ماه اخیر" },
  { id: "365", label: "۱۲ ماه اخیر (یک سال)" },
];

export const PERIODS_EN = [
  { id: "30", label: "Last 30 days" },
  { id: "90", label: "Last 90 days (Quarter)" },
  { id: "180", label: "Last 180 days (6 mo)" },
  { id: "365", label: "Last 365 days (Year)" },
];

export const PERIODS = PERIODS_FA;

export function periodQuery(days: string): { from: string } {
  const from = new Date(Date.now() - Number(days) * 86_400_000);
  return { from: from.toISOString().slice(0, 10) };
}

export function MetaLine({ meta }: { meta: ReportMeta }) {
  const { t } = useLanguage();
  return (
    <p className="xsmall muted" style={{ margin: "4px 0 12px 0" }}>
      {t("بازه زمانی: ", "Period: ")}{date(meta.period.from)} {t("تا ", "to ")}{date(meta.period.to)} ·{" "}
      {t(`گروه‌های کمتر از ${meta.privacy.minGroupSize} کاربر جهت حفظ حریم خصوصی مخفی شده‌اند.`, `Groups smaller than ${meta.privacy.minGroupSize} users suppressed for privacy.`)}{" "}
      {meta.notes.join(" ")}
    </p>
  );
}

export function Delta({ current, previous, higherIsBetter }: { current: number | null; previous: number | null | undefined; higherIsBetter: boolean }) {
  const { t } = useLanguage();
  if (current === null || previous === null || previous === undefined) {
    return <span className="muted">{t("بدون دوره مقایسه‌ای", "No baseline")}</span>;
  }
  const diff = current - previous;
  if (Math.abs(diff) < 0.005) {
    return <span className="muted">{t("بدون تغییر نسبت به دوره قبل", "No change")}</span>;
  }
  const good = higherIsBetter ? diff > 0 : diff < 0;
  return (
    <span className={good ? "delta up-good" : "delta down-bad"}>
      {diff > 0 ? "▲" : "▼"} {Math.abs(diff * 100).toFixed(1)} {t("درصد تغییر نسبت به دوره قبل", "% vs prior period")}
    </span>
  );
}

export function RateTile({ label, value, previous, higherIsBetter, hint }: { label: string; value: number | null; previous?: number | null; higherIsBetter: boolean; hint?: ReactNode }) {
  return (
    <div className="card stat glass-card">
      <span className="label" style={{ fontWeight: 600 }}>{label}</span>
      <span className="value" style={{ fontWeight: 800, color: "var(--ink)" }}>{pct(value)}</span>
      {previous !== undefined && <Delta current={value} previous={previous} higherIsBetter={higherIsBetter} />}
      {hint && <span className="xsmall muted" style={{ marginTop: 2 }}>{hint}</span>}
    </div>
  );
}

export function BehaviorTrend({ trend, title }: { trend: TrendPoint[]; title?: string }) {
  const { isFa, t } = useLanguage();
  const defaultTitle = isFa ? "روند تغییرات رفتاری در طول زمان" : "Behavior Trend Over Time";
  const defaultSubtitle = isFa ? "تصمیمات ماهانه در شبیه‌سازی‌ها (ماه‌های با تعداد کاربر ناکافی مخفی شده‌اند):" : "Monthly simulation decisions (small cohorts suppressed):";
  const visible = trend.filter((item): item is Extract<TrendPoint, { suppressed: false }> => !item.suppressed);
  const hidden = trend.length - visible.length;

  return (
    <Card title={title || defaultTitle} subtitle={defaultSubtitle} className="glass-card">
      {visible.length === 0 ? (
        <Suppressed reason={t("تعداد کاربران برای نمایش روند در این بازه زمانی کافی نیست.", "Not enough cohort activity in this period to display trend.")} />
      ) : (
        <LineChart
          caption={t("نرخ تصمیمات امن، کلیک پرخطر و گزارش‌دهی ماهانه", "Monthly safe decisions, clicks, and reporting rates")}
          labels={monthLabels(visible.map((it) => it.month))}
          series={[
            { id: "safe", label: t("تصمیمات امن", "Safe Decisions"), color: "var(--series-1)", values: visible.map((it) => it.safeDecisionRate) },
            { id: "report", label: t("گزارش‌دهی سریع تهدید", "Reported to SOC"), color: "var(--series-3)", values: visible.map((it) => it.reportRate) },
            { id: "click", label: t("کلیک روی پیوند/پیوست پرخطر", "Interacted / Clicked"), color: "var(--series-2)", values: visible.map((it) => it.clickRate) },
          ]}
        />
      )}
      {hidden > 0 && <p className="xsmall muted">{t(`${hidden} ماه به دلیل حفظ حریم خصوصی مخفی شده است.`, `${hidden} months suppressed for privacy.`)}</p>}
    </Card>
  );
}

const CUE_TRANSLATIONS_FA: Record<string, string> = {
  urgency: "فوریت و عجله (Urgency)",
  authority: "ادعای مقام و اقتدار (Authority)",
  scarcity: "محدودیت و کمیابی (Scarcity)",
  fear: "ترس و تهدید به بستن حساب (Fear)",
  reward: "پاداش یا جایزه (Reward)",
  familiarity: "آشنایی و تشابه نام‌ها (Familiarity)",
  trust: "اعتماد و نام برندهای معتبر (Trust)",
  social_pressure: "فشار اجتماعی و رودربایستی (Social Pressure)",
  impersonation: "جعل هویت مستقیم (Impersonation)",
  curiosity: "کنجکاوی (Curiosity)",
  helpfulness: "تمایل به کمک به همکاران (Helpfulness)",
};

export function ThemesCard({ themes, title }: { themes: Theme[]; title?: string }) {
  const { isFa, t } = useLanguage();
  const defaultTitle = isFa ? "الگوهای آسیب‌پذیری رفتاری و محرک‌های روانی" : "Vulnerability Patterns & Psychological Cues";
  const defaultSubtitle = isFa ? "سهم تصمیمات پرخطر به هنگام وجود هر یک از محرک‌های روانی فریبکارانه:" : "Share of unsafe decisions when each deception cue is present:";
  const visible = themes.filter((theme): theme is Extract<Theme, { suppressed: false }> => !theme.suppressed).sort((a, b) => (b.unsafeRate ?? 0) - (a.unsafeRate ?? 0));

  return (
    <Card title={title || defaultTitle} subtitle={defaultSubtitle} className="glass-card">
      {visible.length === 0 ? (
        <Suppressed reason={t("تعداد کاربران برای نمایش الگوهای رفتاری کافی نیست.", "Cohort too small to display psychological cue breakdown.")} />
      ) : (
        <div className="stack tight">
          {visible.slice(0, 8).map((theme) => (
            <div key={theme.cue} className="stack tight" style={{ gap: 4, marginBottom: 6 }}>
              <div className="row between small">
                <span style={{ fontWeight: 500 }}>{isFa ? (CUE_TRANSLATIONS_FA[theme.cue] || theme.name) : theme.name}</span>
                <span className="tabular secondary" style={{ fontWeight: 600 }}>
                  %{Math.round((theme.unsafeRate ?? 0) * 100)} <span className="xsmall muted">({theme.decisions} {t("تصمیم ثبت‌شده", "decisions")})</span>
                </span>
              </div>
              <div style={{ height: 10, background: "var(--surface-sunken)", borderRadius: 4 }}>
                <div style={{ width: `${(theme.unsafeRate ?? 0) * 100}%`, height: "100%", background: "var(--series-2)", borderRadius: 4 }} />
              </div>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

const SKILL_NAMES_FA: Record<string, string> = {
  phishing_recognition: "شناسایی ایمیل‌های فیشینگ",
  sender_verification: "اعتبارسنجی فرستنده",
  link_verification: "بررسی مقصد پیوندها",
  incident_reporting: "گزارش‌دهی سریع حوادث",
  independent_verification: "تایید از کانال مستقل",
  urgency_resistance: "مقاومت در برابر فوریت و عجله",
  authority_resistance: "تاب‌آوری در برابر ادعای مقام مدیران",
  mfa_awareness: "آگاهی امنیتی MFA",
  credential_hygiene: "بهداشت گذرواژه‌ها",
  data_protection: "حفاظت از داده‌های محرمانه",
  attachment_awareness: "هوشیاری در قبال پیوست‌های مشکوک",
  social_engineering_resistance: "مقاومت در برابر مهندسی اجتماعی",
  suspicious_request_recognition: "تشخیص درخواست‌های غیرعادی",
  password_security: "امنیت گذرواژه‌ها",
  mfa_fatigue_resistance: "مقاومت در برابر بمباران اعلان MFA",
  suspicious_activity_recognition: "شناسایی فعالیت‌های مشکوک",
  safe_decision_making: "تصمیم‌گیری ایمن در ابهام",
  policy_awareness: "آگاهی و پایبندی به خط‌مشی‌ها",
};

export function SkillDistributionCard({ skills, freshness, title }: { skills: SkillDist[]; freshness?: { oldestComputedAt: string | null }; title?: string }) {
  const { isFa, t } = useLanguage();
  const defaultTitle = isFa ? "توزیع سطوح مهارت در بین کل کارکنان" : "Skill Level Distribution";
  const defaultSubtitle = isFa ? "سطوح اثبات‌شده فعلی (کاربران با شواهد ناکافی لحاظ نشده‌اند):" : "Current demonstrated levels (unassessed users excluded):";
  const visible = skills.filter((s): s is Extract<SkillDist, { suppressed: false }> => !s.suppressed);

  return (
    <Card title={title || defaultTitle} subtitle={defaultSubtitle} className="glass-card">
      {visible.length === 0 ? (
        <Suppressed reason={t("تعداد کاربران ارزیابی‌شده برای نمایش سطح مهارت کافی نیست.", "Not enough assessed users to display skill distribution.")} />
      ) : (
        <LevelDistribution rows={visible.map((s) => ({ id: s.skillId, label: isFa ? (SKILL_NAMES_FA[s.skillId] || s.name) : s.name, levels: s.levels }))} />
      )}
      {skills.length > visible.length && (
        <p className="xsmall muted" style={{ marginTop: 8 }}>
          {t(`${skills.length - visible.length} مهارت به دلیل حفظ حریم خصوصی مخفی شده است.`, `${skills.length - visible.length} skills suppressed for privacy.`)}
        </p>
      )}
      {freshness?.oldestComputedAt && (
        <p className="xsmall muted" style={{ marginTop: 6, borderTop: "1px solid var(--border)", paddingTop: 6 }}>
          {t(
            `آخرین بازسنجی و محاسبه مجدد سطوح: ${relativeDays(freshness.oldestComputedAt)}. با گذشت زمان وزن داده‌های قدیمی کاهش می‌یابد.`,
            `Oldest active skill assessment: ${relativeDays(freshness.oldestComputedAt)}. Evidence decays over time.`
          )}
        </p>
      )}
    </Card>
  );
}

export function ChangeCard({ change }: { change: Change }) {
  const { t } = useLanguage();
  return (
    <Card title={t("نرخ بهبود و ارتقای مهارت‌ها", "Skill Level Trajectory")} subtitle={t("مقایسه اولین سطح ارزیابی با آخرین وضعیت برای هر کاربر و مهارت:", "Comparing initial assessed level against latest level per learner-skill:")} className="glass-card">
      {change.suppressed ? (
        <Suppressed reason={change.reason} />
      ) : (
        <div className="stack" style={{ gap: 14 }}>
          <div className="grid three">
            <div className="card stat" style={{ background: "var(--surface-2)", padding: 12 }}>
              <span className="label" style={{ color: "#0d9488", fontWeight: 700 }}>{t("ارتقا یافته", "Improved")}</span>
              <span className="value" style={{ color: "var(--ink)", fontWeight: 800 }}>{pct(change.improvedShare)}</span>
            </div>
            <div className="card stat" style={{ background: "var(--surface-2)", padding: 12 }}>
              <span className="label" style={{ fontWeight: 700 }}>{t("بدون تغییر", "Unchanged")}</span>
              <span className="value" style={{ color: "var(--ink)", fontWeight: 800 }}>{pct(change.unchangedShare)}</span>
            </div>
            <div className="card stat" style={{ background: "var(--surface-2)", padding: 12 }}>
              <span className="label" style={{ color: "var(--danger)", fontWeight: 700 }}>{t("افت کرده", "Declined")}</span>
              <span className="value" style={{ color: "var(--ink)", fontWeight: 800 }}>{pct(change.declinedShare)}</span>
            </div>
          </div>
          <p className="small secondary" style={{ lineHeight: 1.6, margin: 0 }}>
            {t(
              `بر اساس ${change.learnerSkillPairs} جفت سابقه مهارت-کاربر از ${change.learners} فراگیر. `,
              `Across ${change.learnerSkillPairs} learner-skill pairs from ${change.learners} learners. `
            )}
            {change.retention.checks > 0
              ? t(
                  `نرخ ماندگاری مهارت: ${pct(change.retention.retainedShare)} از مهارت‌های مسلط پس از ۹۰ روز بازآزمایی همچنان در سطح مسلط باقی مانده‌اند (${change.retention.checks} آزمون ماندگاری).`,
                  `Skill retention: ${pct(change.retention.retainedShare)} of proficient skills remained proficient after a 90-day reassessment (${change.retention.checks} checks).`
                )
              : t(
                  "بررسی‌های ماندگاری مهارت (سنجش مجدد پس از ۹۰ روز) با تکمیل تمرینات بیشتر ظاهر می‌شوند.",
                  "Retention checks (reassessments after 90 days) will appear as learners practice over time."
                )}
          </p>
          <p className="xsmall muted" style={{ margin: 0 }}>
            {t(
              "نکته: بهبود سطح نشان‌دهنده ارتقای رفتار در شبیه‌سازی‌ها است و به‌تنهایی تضمین‌کننده کاهش صفر ریسک نیست.",
              "Note: Level improvements reflect simulation behavior and do not guarantee zero risk."
            )}
          </p>
        </div>
      )}
    </Card>
  );
}

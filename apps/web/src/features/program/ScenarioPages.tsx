import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { get } from "../../api/client";
import { Card, ChallengeDots, ClassificationBadge, ErrorNotice, Loading, PageHeader } from "../../components/ui";
import { num, pct } from "../../lib/format";
import { useLanguage } from "../../lib/i18n";
import type { ReportMeta } from "./reportTypes";
import { MetaLine, PERIODS_EN, PERIODS_FA, periodQuery } from "./shared";

interface ScenarioRow {
  scenarioVersionId: string;
  key: string;
  version: number;
  title: string;
  status: string;
  domain: string;
  challengeLevel: number;
  sessionsStarted: number;
  sessionsCompleted: number;
  learners: number;
  completionRate: number | null;
  abandonmentRate: number | null;
  safeDecisionRate: number | null;
  unsafeDecisionRate: number | null;
  firstDecisionSafeRate: number | null;
  medianDecisionSeconds: number | null;
  reportRate: number | null;
  subsequentSafeRateAfterUnsafe: number | null;
  subsequentSamples: number;
  calibration: { flag: string; label: string };
}

const FLAG_BADGE: Record<string, string> = {
  within_expected_range: "good",
  insufficient_data: "",
  possibly_too_easy: "warning",
  review_for_ambiguity_or_difficulty: "warning",
  review_length_or_clarity: "warning",
  difficulty_miscalibrated: "warning",
};

const CALIBRATION_LABELS_FA: Record<string, string> = {
  within_expected_range: "در محدوده مورد انتظار و استاندارد",
  insufficient_data: "داده‌های آماری هنوز ناکافی است",
  possibly_too_easy: "احتمالاً بیش از حد ساده و بدیهی است",
  review_for_ambiguity_or_difficulty: "نیازمند بازبینی از نظر ابهام یا دشواری زیاد",
  review_length_or_clarity: "نیازمند بازبینی طول سناریو یا شفافیت گزینه‌ها",
  difficulty_miscalibrated: "کالیبراسیون سختی سناریو نامتعادل است",
};

const CALIBRATION_LABELS_EN: Record<string, string> = {
  within_expected_range: "Within expected range",
  insufficient_data: "Insufficient data",
  possibly_too_easy: "Possibly too easy",
  review_for_ambiguity_or_difficulty: "Review for ambiguity or high difficulty",
  review_length_or_clarity: "Review scenario length or option clarity",
  difficulty_miscalibrated: "Difficulty miscalibrated",
};

const SCENARIO_TITLES_FA: Record<string, { title: string; controlCode?: string }> = {
  "PHISH-001": { title: "اخطار پر شدن صندوق پست الکترونیک", controlCode: "NIST AT-2(1)" },
  "PHISH-002": { title: "اشتراک‌گذاری برنامه مالی سه‌ماهه", controlCode: "NIST SI-4" },
  "PHISH-003": { title: "مهلت نهایی به‌روزرسانی اطلاعات حقوق و دستمزد", controlCode: "NIST AT-2" },
  "PHISH-004": { title: "پرتال محرمانه بررسی اعضای هیئت‌مدیره", controlCode: "NIST AC-3" },
  "BEC-001": { title: "درخواست پرداخت فوری از طرف مدیرعامل", controlCode: "NIST AT-2 / PR.AC" },
  "BEC-002": { title: "اعلام تغییر شماره حساب بانکی تامین‌کننده", controlCode: "NIST AC-3 / IA-2" },
  "BEC-003": { title: "خرید فوری کارت هدیه برای رویداد مشتریان", controlCode: "NIST AT-2" },
  "DATA-001": { title: "درخواست فهرست مشتریان در تعطیلات آخر هفته", controlCode: "NIST MP-4 / SC-8" },
  "IR-001": { title: "گمان می‌کنم روی یک لینک مشکوک کلیک کرده‌ام!", controlCode: "NIST IR-6" },
  "MAL-001": { title: "فایل فشرده فاکتور معوقه مالی", controlCode: "NIST SI-3" },
  "MFA-001": { title: "بمباران اعلان‌های تایید هویت در نیمه‌شب", controlCode: "NIST IA-2(2)" },
  "PWD-001": { title: "امانت دادن حساب کاربری به همکار موقت", controlCode: "NIST IA-5" },
  "SE-001": { title: "درخواست دسترسی از راه دور کارشناس پیمانکار", controlCode: "NIST AT-2(2)" },
  "SMISH-001": { title: "پیامک پرداخت هزینه ترخیص و ارسال مرسوله پستی", controlCode: "NIST AT-2(1)" },
  "VISH-001": { title: "تماس تلفنی از مرکز پشتیبانی فناوری (Helpdesk)", controlCode: "NIST AT-2(2)" },
};

const CUE_NAMES_FA: Record<string, string> = {
  urgency: "فوریت و عجله (Urgency)",
  authority: "ادعای اقتدار و مقام (Authority)",
  scarcity: "محدودیت و کمیابی (Scarcity)",
  fear: "ترس و تهدید (Fear)",
  reward: "پاداش یا جایزه (Reward)",
  familiarity: "آشنایی و تشابه نام‌ها (Familiarity)",
  trust: "اعتماد به برند (Trust)",
  social_pressure: "فشار اجتماعی و رودربایستی (Social Pressure)",
  impersonation: "جعل هویت مستقیم (Impersonation)",
  curiosity: "کنجکاوی (Curiosity)",
  helpfulness: "تمایل به کمک (Helpfulness)",
};

const DIFFICULTY_LABELS_FA: Record<string, string> = {
  cueSubtlety: "پنهان بودن نشانه‌های هشداردهنده",
  contextRealism: "شباهت بالا به مکاتبات واقعی روزمره",
  ambiguity: "وجود نشانه‌های مشروع گمراه‌کننده",
  urgencyPressure: "شدت فشار فوریت و شتاب‌زدگی",
  authorityPressure: "ادعای اقتدار و دستور از مقامات ارشد",
  socialPressure: "فشار اجتماعی و رودربایستی با همکاران",
  technicalComplexity: "پیچیدگی فنی حمله و سناریو",
};

const DIFFICULTY_LABELS_EN: Record<string, string> = {
  cueSubtlety: "Cue Subtlety",
  contextRealism: "Context Realism",
  ambiguity: "Ambiguity",
  urgencyPressure: "Urgency Pressure",
  authorityPressure: "Authority Pressure",
  socialPressure: "Social Pressure",
  technicalComplexity: "Technical Complexity",
};

export function ScenarioEffectivenessPage() {
  const [period, setPeriod] = useState("365");
  const { isFa, t } = useLanguage();
  const periods = isFa ? PERIODS_FA : PERIODS_EN;
  const report = useQuery({ queryKey: ["scenario-effectiveness", period], queryFn: () => get<ReportMeta & { scenarios: ScenarioRow[] }>("/reports/scenarios", periodQuery(period)) });
  if (report.isLoading) return <Loading label={t("در حال دریافت آمار اثربخشی سناریوها...", "Loading scenario calibration report...")} />;
  if (report.error) return <ErrorNotice error={report.error} />;
  const r = report.data!;
  const flagged = r.scenarios.filter((s) => FLAG_BADGE[s.calibration.flag] === "warning");

  return (
    <div className={isFa ? "rtl" : "ltr"} style={{ direction: isFa ? "rtl" : "ltr", textAlign: isFa ? "right" : "left" }}>
      <PageHeader
        eyebrow={t("شاخص‌های ارزیابی برنامه", "Program Evaluation")}
        title={t("اثربخشی و کالیبراسیون سناریوها", "Scenario Effectiveness & Calibration")}
        description={t(
          "سناریوها نیز ارزیابی می‌شوند. سناریویی که همه بلافاصله در آن موفق شوند ممکن است بیش از حد واضح و ساده باشد؛ و سناریویی که تقریباً همه در آن مردود شوند ممکن است مبهم یا غیرواقعی طراحی شده باشد.",
          "Scenarios are evaluated too. If everyone succeeds immediately, the scenario may be too obvious; if everyone fails, it may be ambiguous or uncalibrated."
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

      {flagged.length > 0 && (
        <div className="callout glass-card" style={{ marginBottom: 16, borderInlineStart: "4px solid #f59e0b" }}>
          <strong style={{ color: "#d97706" }}>
            {t(`⚠️ ${flagged.length} نسخه سناریو نیازمند بازبینی تشخیص داده شدند.`, `⚠️ ${flagged.length} scenario version(s) flagged for author review.`)}
          </strong>
          <p style={{ margin: "4px 0 0 0", fontSize: "0.85rem" }}>
            {t(
              "این نشان‌ها بر اساس آستانه‌های آماری برای ارزیابی کارشناس طراح صادر شده‌اند و به منزله خطای قطعی نیستند.",
              "Flags are heuristic indicators to guide authoring improvements, not definitive defects."
            )}
          </p>
        </div>
      )}
      <Card className="flush glass-card">
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th style={{ width: "26%" }}>{t("سناریو و شناسه", "Scenario & Key")}</th>
                <th style={{ width: "10%" }}>{t("سطح چالش", "Challenge")}</th>
                <th className="num" style={{ width: "8%" }}>{t("اجراها", "Starts")}</th>
                <th className="num" style={{ width: "8%" }}>{t("تکمیل", "Compl.")}</th>
                <th className="num" style={{ width: "10%", color: "#0d9488" }}>{t("تصمیم اول امن", "First Safe")}</th>
                <th className="num" style={{ width: "10%", color: "var(--danger)" }}>{t("تصمیم پرخطر", "Unsafe")}</th>
                <th className="num" style={{ width: "8%" }}>{t("میانه زمان", "Median Time")}</th>
                <th className="num" style={{ width: "8%", color: "var(--accent)" }}>{t("گزارش‌دهی", "Reported")}</th>
                <th className="num" style={{ width: "10%" }} title={t("پس از یک تصمیم پرخطر در این سناریو، چه درصدی از تصمیمات بعدی همان فراگیر در سناریوهای دیگر امن بوده است.", "Subsequent safe rate after unsafe decision in this scenario")}>
                  {t("رفتار امن بعدی*", "Subsequent Safe*")}
                </th>
                <th style={{ width: "12%", textAlign: "center" }}>{t("وضعیت کالیبراسیون", "Calibration Status")}</th>
              </tr>
            </thead>
            <tbody>
              {r.scenarios.map((s) => {
                const meta = SCENARIO_TITLES_FA[s.key];
                const calText = isFa
                  ? (CALIBRATION_LABELS_FA[s.calibration.flag] || s.calibration.label)
                  : (CALIBRATION_LABELS_EN[s.calibration.flag] || s.calibration.label);
                const scenarioTitle = isFa && meta?.title ? meta.title : s.title;

                return (
                  <tr key={s.scenarioVersionId}>
                    <td>
                      <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                        <Link to={`/program/scenarios/${s.scenarioVersionId}`} style={{ fontWeight: 700, fontSize: "0.93rem", color: "var(--accent)" }}>
                          {scenarioTitle}
                        </Link>
                        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                          <span className="xsmall muted mono">
                            {s.key} v{s.version} · {isFa ? ({ active: "فعال", draft: "پیش‌نویس", archived: "بایگانی" }[s.status] || s.status) : s.status}
                          </span>
                          {meta?.controlCode && (
                            <span className="grc-tag grc-badge-indigo" style={{ fontSize: "0.68rem", padding: "1px 5px", borderRadius: 4 }}>
                              {meta.controlCode}
                            </span>
                          )}
                        </div>
                      </div>
                    </td>
                    <td>
                      <ChallengeDots level={s.challengeLevel} />
                    </td>
                    <td className="num">{num(s.sessionsStarted)}</td>
                    <td className="num">{pct(s.completionRate)}</td>
                    <td className="num" style={{ fontWeight: 700, color: "#0d9488" }}>{pct(s.firstDecisionSafeRate)}</td>
                    <td className="num" style={{ fontWeight: 700, color: (s.unsafeDecisionRate ?? 0) > 0.25 ? "var(--danger)" : "inherit" }}>
                      {pct(s.unsafeDecisionRate)}
                    </td>
                    <td className="num">{s.medianDecisionSeconds === null ? "—" : `${s.medianDecisionSeconds} ${t("ثانیه", "s")}`}</td>
                    <td className="num" style={{ fontWeight: 700, color: "var(--accent)" }}>{pct(s.reportRate)}</td>
                    <td className="num">
                      <span style={{ fontWeight: 600 }}>{pct(s.subsequentSafeRateAfterUnsafe)}</span>
                      {s.subsequentSamples > 0 && <div className="xsmall muted">({s.subsequentSamples} {t("نمونه", "samples")})</div>}
                    </td>
                    <td style={{ textAlign: "center" }}>
                      <span className={`badge ${FLAG_BADGE[s.calibration.flag] ?? ""}`} style={{ whiteSpace: "normal", fontSize: "0.75rem", lineHeight: 1.3 }}>
                        {FLAG_BADGE[s.calibration.flag] === "good" ? "✓ " : FLAG_BADGE[s.calibration.flag] === "warning" ? "⚑ " : ""}
                        {calText}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
      <p className="xsmall muted" style={{ marginTop: 12 }}>
        {t(
          "* همبستگی مشاهده‌شده در رفتار پس‌آیند؛ این شاخص رابطه همبستگی رفتاری را نشان می‌دهد و اثبات رابطه علّی قطعی صرفاً به این سناریو نیست.",
          "* Observational correlation only; indicates subsequent safe behavior across cohort without claiming sole causation."
        )}
      </p>
    </div>
  );
}

interface ScenarioDetail extends ReportMeta {
  scenario: { key: string; version: number; title: string; status: string; difficulty: Record<string, number>; challengeLevel: number };
  summary: ScenarioRow | null;
  nodes: Array<{
    nodeId: string;
    prompt: string;
    artifactType: string;
    cues: Array<{ id: string; name: string }>;
    responses: number;
    options: Array<{ optionId: string; label: string; classification: string; count: number; share: number | null; medianDecisionSeconds: number | null; inspectedBeforeShare: number | null }>;
  }>;
}

export function ScenarioDetailPage() {
  const { versionId } = useParams();
  const { isFa, t } = useLanguage();
  const detail = useQuery({ queryKey: ["scenario-detail", versionId], queryFn: () => get<ScenarioDetail>(`/reports/scenarios/${versionId}`, periodQuery("365")) });
  if (detail.isLoading) return <Loading label={t("در حال دریافت جزئیات و ساختار گره‌های سناریو...", "Loading scenario node detail...")} />;
  if (detail.error) return <ErrorNotice error={detail.error} />;
  const d = detail.data!;
  const meta = SCENARIO_TITLES_FA[d.scenario.key];
  const calText = d.summary
    ? isFa
      ? (CALIBRATION_LABELS_FA[d.summary.calibration.flag] || d.summary.calibration.label)
      : (CALIBRATION_LABELS_EN[d.summary.calibration.flag] || d.summary.calibration.label)
    : "";
  const scenarioTitle = isFa && meta?.title ? meta.title : d.scenario.title;
  const difficultyLabels = isFa ? DIFFICULTY_LABELS_FA : DIFFICULTY_LABELS_EN;

  return (
    <div className={isFa ? "rtl" : "ltr"} style={{ direction: isFa ? "rtl" : "ltr", textAlign: isFa ? "right" : "left" }}>
      <PageHeader
        eyebrow={`${d.scenario.key} · ${t(`نسخه ${d.scenario.version}`, `v${d.scenario.version}`)} · ${isFa ? ({ active: "فعال", draft: "پیش‌نویس", archived: "بایگانی" }[d.scenario.status] || d.scenario.status) : d.scenario.status}`}
        title={scenarioTitle}
        actions={<Link className="btn" to="/program/scenarios">{t("بازگشت به فهرست سناریوها", "Back to Scenarios")}</Link>}
      />
      <MetaLine meta={d} />
      <div className="grid sidebar-right" style={{ marginTop: 16 }}>
        <div className="stack" style={{ gap: 16 }}>
          <h2 style={{ fontSize: "1.15rem", fontWeight: 700, margin: "0 0 4px 0" }}>{t("گره‌های تصمیم‌گیری و گزینه‌ها", "Decision Nodes & Options")}</h2>
          {d.nodes.map((node, idx) => (
            <Card
              key={node.nodeId}
              title={`${t(`مرحله ${idx + 1}`, `Node ${idx + 1}`)}: ${node.prompt}`}
              subtitle={`${node.artifactType} · ${num(node.responses)} ${t("پاسخ ثبت‌شده", "responses")}${
                node.cues.length ? ` · ${t("نشانه‌های فریب: ", "Cues: ")}${node.cues.map((c) => (isFa ? (CUE_NAMES_FA[c.id] || c.name) : c.name)).join(isFa ? "، " : ", ")}` : ""
              }`}
              className="glass-card"
            >
              {node.responses === 0 ? (
                <p className="small muted">{t("هیچ پاسخی در این بازه زمانی ثبت نشده است.", "No responses recorded in this period.")}</p>
              ) : (
                <div className="stack" style={{ gap: 14 }}>
                  {node.options.map((o) => (
                    <div key={o.optionId} className="stack tight" style={{ gap: 6, background: "var(--surface-2)", padding: 12, borderRadius: 8 }}>
                      <div className="row between small" style={{ alignItems: "flex-start" }}>
                        <span style={{ maxWidth: "65%", fontWeight: 600 }}>{o.label}</span>
                        <div className="row" style={{ gap: 8, alignItems: "center" }}>
                          <ClassificationBadge classification={o.classification} />
                          <span className="tabular" style={{ minWidth: 48, textAlign: "left", fontWeight: 700, color: "var(--ink)" }}>
                            {pct(o.share)}
                          </span>
                        </div>
                      </div>
                      <div style={{ height: 8, background: "var(--surface-sunken)", borderRadius: 4 }}>
                        <div
                          style={{
                            width: `${(o.share ?? 0) * 100}%`,
                            height: "100%",
                            background: o.classification === "safe" ? "#0d9488" : o.classification === "unsafe" ? "var(--danger)" : "var(--series-1)",
                            borderRadius: 4,
                          }}
                        />
                      </div>
                      <span className="xsmall muted" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                        <span>👥 {num(o.count)} {t("نفر این گزینه را انتخاب کردند", "learners selected this")}</span>
                        {o.medianDecisionSeconds !== null && <span>⏱️ {t(`میانه زمان تفکر: ${o.medianDecisionSeconds} ثانیه`, `Median response: ${o.medianDecisionSeconds}s`)}</span>}
                        {o.inspectedBeforeShare !== null && <span>🔍 {pct(o.inspectedBeforeShare)} {t("ابتدا جزئیات فرستنده را بررسی کردند", "inspected details first")}</span>}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          ))}
        </div>

        <div className="stack" style={{ gap: 16 }}>
          <Card title={t("ابعاد سختی طراحی‌شده", "Difficulty Profile")} className="glass-card">
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
              <span className="small muted">{t("سطح کلی چالش:", "Target challenge:")}</span>
              <ChallengeDots level={d.scenario.challengeLevel} />
            </div>
            <dl className="kv" style={{ marginTop: 10 }}>
              {Object.entries(d.scenario.difficulty).map(([k, v]) => (
                <FragmentKV key={k} label={difficultyLabels[k] ?? k} value={`${v}/5`} />
              ))}
            </dl>
          </Card>

          {d.summary && (
            <Card title={t("شاخص‌های کالیبراسیون", "Calibration Indicators")} className="glass-card">
              <div style={{ marginBottom: 12 }}>
                <span className={`badge ${FLAG_BADGE[d.summary.calibration.flag] ?? ""}`} style={{ fontSize: "0.82rem" }}>
                  {calText}
                </span>
              </div>
              <dl className="kv" style={{ marginTop: 10 }}>
                <FragmentKV label={t("کل دفعات اجرا", "Sessions started")} value={`${num(d.summary.sessionsStarted)}`} />
                <FragmentKV label={t("نرخ رها کردن سناریو", "Abandonment rate")} value={pct(d.summary.abandonmentRate)} />
                <FragmentKV label={t("تصمیم اول امن", "First decision safe")} value={pct(d.summary.firstDecisionSafeRate)} />
                <FragmentKV label={t("تصمیمات پرخطر", "Unsafe decisions")} value={pct(d.summary.unsafeDecisionRate)} />
                <FragmentKV label={t("نرخ گزارش‌دهی سریع", "Report rate")} value={pct(d.summary.reportRate)} />
              </dl>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}

function FragmentKV({ label, value }: { label: string; value: string }) {
  return (
    <>
      <dt>{label}</dt>
      <dd style={{ fontWeight: 600 }}>{value}</dd>
    </>
  );
}

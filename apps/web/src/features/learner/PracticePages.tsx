import type { PublicSessionView } from "@awareness/domain";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ApiError, get, post } from "../../api/client";
import { Card, ClassificationBadge, ErrorNotice, LevelMeter, Loading, OutcomeBadge, PageHeader, TrendBadge, type Level } from "../../components/ui";
import { ScenarioPlayer, type PlayerCommand } from "../player/ScenarioPlayer";
import { useTaxonomy } from "../../lib/taxonomy";
import { useLanguage } from "../../lib/i18n";

const SCENARIOS_FA: Record<string, { title: string; controlCode?: string }> = {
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

const CUE_TRANSLATIONS_FA: Record<string, string> = {
  urgency: "فوریت و عجله زمانی",
  authority: "ادعای اقتدار و دستور مدیران",
  scarcity: "محدودیت و کمیابی",
  fear: "ترس و تهدید به بستن حساب",
  reward: "پاداش یا جایزه",
  familiarity: "تشابه نام و آشنایی",
  trust: "اعتماد به نام برند",
  social_pressure: "رودربایستی و فشار اجتماعی",
  impersonation: "جعل هویت مستقیم",
  curiosity: "کنجکاوی",
  helpfulness: "تمایل به کمک به دیگران",
};

export function PracticePage() {
  const { sessionId } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const taxonomy = useTaxonomy();
  const { isFa, t } = useLanguage();
  const key = ["session", sessionId];
  const session = useQuery({ queryKey: key, queryFn: () => get<{ view: PublicSessionView }>(`/sessions/${sessionId}`) });

  const command = useMutation({
    mutationFn: (cmd: PlayerCommand | { type: "abandon" }) =>
      post<{ view: PublicSessionView }>(`/sessions/${sessionId}/commands`, { expectedSeq: session.data!.view.seq, command: cmd }),
    onSuccess: (data) => {
      queryClient.setQueryData(key, data);
      if (data.view.status !== "in_progress") void queryClient.invalidateQueries({ queryKey: ["home"] });
    },
    onError: (error) => {
      if (error instanceof ApiError && error.status === 409) void session.refetch();
    },
  });

  if (session.isLoading) return <Loading label={t("در حال آماده‌سازی و بارگذاری سناریو...", "Loading practice scenario...")} />;
  if (session.error) return <ErrorNotice error={session.error} />;
  const view = session.data!.view;
  const meta = SCENARIOS_FA[view.scenario.key];
  const title = isFa && meta?.title ? meta.title : view.scenario.title;

  const exit = () => {
    if (window.confirm(t("آیا از خروج از این سناریو اطمینان دارید؟ این سناریو به عنوان رهاشده/ناتمام ثبت خواهد شد.", "Are you sure you want to exit? This scenario will be marked as abandoned."))) {
      command.mutate({ type: "abandon" }, { onSuccess: () => navigate("/library") });
    }
  };

  const decisionEyebrow = isFa
    ? `تصمیم‌گیری مرحله ${Math.min(view.progress.decisionsMade + 1, Math.max(view.progress.maxDecisionPoints, 1))} از ${view.progress.maxDecisionPoints}`
    : `Decision ${Math.min(view.progress.decisionsMade + 1, Math.max(view.progress.maxDecisionPoints, 1))} of ${view.progress.maxDecisionPoints}`;

  return (
    <div className={isFa ? "rtl" : "ltr"} style={{ direction: isFa ? "rtl" : "ltr", textAlign: isFa ? "right" : "left" }}>
      <PageHeader
        eyebrow={view.status === "in_progress" ? decisionEyebrow : t("محیط اجرای سناریوی شبیه‌سازی", "Simulation Scenario")}
        title={title}
        actions={
          view.status === "in_progress" ? (
            <button className="btn ghost danger" onClick={exit}>
              {t("انصراف و خروج ✕", "Abandon & Exit ✕")}
            </button>
          ) : (
            <Link className="btn ghost" to="/history">
              {t("بازگشت به تاریخچه سوابق", "Back to History")}
            </Link>
          )
        }
      />
      {command.error && !(command.error instanceof ApiError && command.error.status === 409) ? <ErrorNotice error={command.error} /> : null}
      {view.status === "abandoned" ? (
        <Card className="glass-card" style={{ marginTop: 16 }}>
          <p>{t("این سناریو به صورت نیمه‌کاره رها شده است. شما می‌توانید در هر زمان از بانک سناریوها آن را مجدداً آغاز کنید.", "This scenario was abandoned. You can restart it from the scenario library at any time.")}</p>
          <div style={{ marginTop: 14 }}>
            <Link className="btn primary" to="/library">
              {t("رفتن به بانک سناریوها ➔", "Go to Library ➔")}
            </Link>
          </div>
        </Card>
      ) : (
        <div style={{ marginTop: 16 }}>
          <ScenarioPlayer
            view={view}
            busy={command.isPending}
            onCommand={(cmd) => command.mutate(cmd)}
            skillName={(id) => (isFa ? (SKILL_NAMES_FA[id] || taxonomy.skillName(id)) : taxonomy.skillName(id))}
            endActions={
              <>
                <Link className="btn primary" to={`/practice/${sessionId}/debrief`} style={{ fontWeight: 700 }}>
                  {t("مشاهده تحلیل و کارنامه سناریو ➔", "View Debrief & Analysis ➔")}
                </Link>
                <Link className="btn ghost" to="/library">
                  {t("انتخاب سناریوی بعدی", "Next Scenario")}
                </Link>
                <Link className="btn ghost" to="/history">
                  {t("سوابق تمرین‌ها", "Practice History")}
                </Link>
              </>
            }
          />
        </div>
      )}
    </div>
  );
}

interface DebriefDto {
  scenario: { key: string; version: number; title: string };
  result: { safeCount: number; partiallySafeCount: number; unsafeCount: number; outcome: string };
  decisions: Array<{
    nodeId: string;
    optionLabel: string;
    classification: string;
    feedback: { whatHappened: string; why: string; signals: string[]; nextTime: string } | null;
    cues: string[];
    inspectedBefore: string[];
    safestAlternative: { label: string } | null;
  }>;
  learningObjectives: Array<{ id: string; objective: string; expectedOutcome: string }>;
  end: { outcome: string; title: string; summary: string } | null;
  skillsExercised: Array<{ skillId: string; name: string; direction: string; currentLevel: Level; trend: string }>;
  cueNames: Record<string, string>;
  trainingModules: Array<{ id: string; title: string; summary: string; durationMinutes: number }>;
}

export function DebriefPage() {
  const { sessionId } = useParams();
  const { isFa, t } = useLanguage();
  const debrief = useQuery({ queryKey: ["debrief", sessionId], queryFn: () => get<DebriefDto>(`/sessions/${sessionId}/debrief`) });
  if (debrief.isLoading) return <Loading label={t("در حال دریافت کارنامه و تحلیل تصمیمات شما...", "Loading scenario debrief...")} />;
  if (debrief.error) return <ErrorNotice error={debrief.error} />;
  const d = debrief.data!;
  const hadRisk = d.result.unsafeCount + d.result.partiallySafeCount > 0;
  const meta = SCENARIOS_FA[d.scenario.key];
  const title = isFa && meta?.title ? meta.title : d.scenario.title;

  return (
    <div className={isFa ? "rtl" : "ltr"} style={{ direction: isFa ? "rtl" : "ltr", textAlign: isFa ? "right" : "left" }}>
      <PageHeader
        eyebrow={t("تحلیل عملکرد و کارنامه سناریو", "Scenario Debrief & Analysis")}
        title={title}
        description={
          hadRisk
            ? t("هر سناریو یک فرصت یادگیری است. در ادامه تحلیل تصمیمات و نکات کلیدی برای محیط واقعی ارائه شده است.", "Every simulation is a learning opportunity. Below is an analysis of your decisions and key cues.")
            : t("عملکرد عالی و هوشیارانه! نکات کلیدی و عوامل موفقیت شما در این شبیه‌سازی در ادامه جمع‌بندی شده‌اند.", "Excellent vigilance! Key success factors and reinforced skills are summarized below.")
        }
        actions={
          <div className="row" style={{ gap: 8 }}>
            <Link to="/library" className="btn primary">
              {t("انجام تمرین بعدی ➔", "Next Practice ➔")}
            </Link>
            <Link to="/history" className="btn ghost">
              {t("سوابق تمرینات", "History")}
            </Link>
          </div>
        }
      />

      <div className="grid sidebar-right" style={{ marginTop: 20 }}>
        <div className="stack" style={{ gap: 16 }}>
          <Card title={t("تصمیمات اتخاذ شده توسط شما", "Your Decisions")} actions={<OutcomeBadge outcome={d.result.outcome} />} className="glass-card">
            <ol className="stack" style={{ margin: 0, paddingInlineStart: 0, listStyle: "none", gap: 18 }}>
              {d.decisions.map((decision, i) => (
                <li key={decision.nodeId} className="stack tight" style={{ paddingBottom: 16, borderBottom: i < d.decisions.length - 1 ? "1px solid var(--border)" : "none" }}>
                  <div className="row between" style={{ alignItems: "center" }}>
                    <strong style={{ fontSize: "0.95rem", color: "var(--ink)" }}>
                      {t(`مرحله ${i + 1}: «${decision.optionLabel}»`, `Step ${i + 1}: "${decision.optionLabel}"`)}
                    </strong>
                    <ClassificationBadge classification={decision.classification} />
                  </div>
                  {decision.feedback && <p className="small secondary" style={{ lineHeight: 1.6, marginTop: 4 }}>{decision.feedback.why}</p>}
                  {decision.feedback && decision.feedback.signals.length > 0 && (
                    <div className="row xsmall" style={{ gap: 6, marginTop: 4 }}>
                      <span className="muted" style={{ fontWeight: 600 }}>{t("نشانه‌های هشدار:", "Warning Signals:")}</span>
                      {decision.feedback.signals.map((s) => (
                        <span key={s} className="chip" style={{ fontSize: "0.72rem" }}>
                          {s}
                        </span>
                      ))}
                    </div>
                  )}
                  {decision.safestAlternative && (
                    <p className="small" style={{ marginTop: 4 }}>
                      <span className="muted" style={{ fontWeight: 600 }}>{t("گزینه کاملاً امن در این موقعیت: ", "Safest alternative: ")}</span>
                      <strong style={{ color: "#0d9488" }}>«{decision.safestAlternative.label}»</strong>
                    </p>
                  )}
                  {decision.feedback && (
                    <div className="callout accent small" style={{ borderInlineStart: "3px solid var(--accent)", marginTop: 8 }}>
                      <strong style={{ color: "var(--accent)" }}>{t("توصیه برای نوبت بعد: ", "Next time: ")}</strong>
                      <span>{decision.feedback.nextTime}</span>
                    </div>
                  )}
                  <span className="xsmall muted" style={{ marginTop: 6 }}>
                    {decision.inspectedBefore.length > 0
                      ? t(`شما قبل از تصمیم‌گیری ${decision.inspectedBefore.length} جزئیات و نشانه را بررسی کردید.`, `You inspected ${decision.inspectedBefore.length} items before deciding.`)
                      : t("تصمیم‌گیری بدون بررسی اولیه جزئیات فرستنده/لینک انجام شد.", "Decided without inspecting sender or link details first.")}
                    {decision.cues.length > 0 &&
                      ` ${t("محرک‌های روانی حاضر: ", "Cues present: ")}${decision.cues.map((c) => (isFa ? (CUE_TRANSLATIONS_FA[c] || d.cueNames[c] || c) : (d.cueNames[c] || c))).join(", ")}.`}
                  </span>
                </li>
              ))}
            </ol>
          </Card>

          {d.end && (
            <Card title={t("نتیجه نهایی سناریو", "Final Outcome")} className="glass-card">
              <strong style={{ fontSize: "1.05rem", color: "var(--ink)" }}>{d.end.title}</strong>
              <p className="secondary small" style={{ marginTop: 6, lineHeight: 1.6 }}>
                {d.end.summary}
              </p>
            </Card>
          )}
        </div>

        <div className="stack" style={{ gap: 16 }}>
          {d.trainingModules.length > 0 && (
            <Card title={t("آموزش‌های یادآوری مرتبط (اختیاری)", "Suggested Refresher Modules")} subtitle={t("پیشنهاد شده به دلیل ثبت تصمیم پرخطر در این سناریو:", "Recommended based on risky decision observed:")} className="glass-card">
              <div className="stack tight" style={{ gap: 10 }}>
                {d.trainingModules.map((m) => (
                  <Link key={m.id} to={`/training/${m.id}`} className="card" style={{ padding: 12, textDecoration: "none", color: "inherit", background: "var(--surface-2)", borderRadius: 10 }}>
                    <strong className="small" style={{ color: "var(--accent)" }}>{m.title}</strong>
                    <p className="xsmall muted" style={{ marginTop: 3 }}>
                      ⏱️ {m.durationMinutes} {t("دقیقه", "min")} · {m.summary}
                    </p>
                  </Link>
                ))}
              </div>
            </Card>
          )}

          <Card title={t("مهارت‌های سنجیده‌شده در این سناریو", "Skills Exercised")} className="glass-card">
            <div className="stack tight" style={{ gap: 10 }}>
              {d.skillsExercised.map((s) => (
                <div key={s.skillId} className="stack tight" style={{ gap: 4, padding: "8px 0", borderBottom: "1px solid var(--border)" }}>
                  <div className="row between">
                    <span className="small" style={{ fontWeight: 600 }}>
                      {isFa ? (SKILL_NAMES_FA[s.skillId] || s.name) : s.name}
                    </span>
                    <span className={`xsmall ${s.direction === "reinforced" ? "good" : "muted"}`} style={{ fontWeight: 600 }}>
                      {s.direction === "reinforced" ? t("✓ تقویت شد", "✓ Reinforced") : t("نیاز به تمرین", "Needs practice")}
                    </span>
                  </div>
                  <div className="row between">
                    <LevelMeter level={s.currentLevel} compact />
                    <TrendBadge trend={s.trend} />
                  </div>
                </div>
              ))}
            </div>
          </Card>

          <Card title={t("اهداف آموزشی سناریو", "Learning Objectives")} className="glass-card">
            <ul className="small" style={{ margin: 0, paddingInlineStart: 18, lineHeight: 1.6 }}>
              {d.learningObjectives.map((o) => (
                <li key={o.id}>{o.expectedOutcome}</li>
              ))}
            </ul>
            <p className="xsmall muted" style={{ marginTop: 10 }}>
              {t(`شناسه سناریو: ${d.scenario.key} · نسخه ${d.scenario.version}`, `Scenario key: ${d.scenario.key} · v${d.scenario.version}`)}
            </p>
          </Card>
        </div>
      </div>
    </div>
  );
}

interface TrainingDto {
  id: string;
  title: string;
  summary: string;
  durationMinutes: number;
  keyActions: string[];
  sections: Array<{ heading: string; body: string }>;
  checkYourself: { question: string; answer: string };
  skills: Array<{ id: string; name: string }>;
}

export function TrainingPage() {
  const { moduleId } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { isFa, t } = useLanguage();
  const next = params.get("next");
  const training = useQuery({ queryKey: ["training", moduleId], queryFn: () => get<TrainingDto>(`/training/${moduleId}`) });
  const complete = useMutation({
    mutationFn: async () => {
      await post(`/training/${moduleId}/complete`);
      if (next) return post<{ sessionId: string }>("/sessions", { recommendationId: next });
      return null;
    },
    onSuccess: (session) => navigate(session ? `/practice/${session.sessionId}` : "/library"),
  });
  if (training.isLoading) return <Loading label={t("در حال دریافت محتوای بازآموزی...", "Loading refresher module...")} />;
  if (training.error) return <ErrorNotice error={training.error} />;
  const trData = training.data!;

  return (
    <div style={{ maxWidth: 760, direction: isFa ? "rtl" : "ltr", textAlign: isFa ? "right" : "left" }} className={`stack ${isFa ? "rtl" : "ltr"}`}>
      <PageHeader
        eyebrow={t(`یادآوری آموزشی · ${trData.durationMinutes} دقیقه`, `Refresher · ${trData.durationMinutes} min`)}
        title={trData.title}
        description={trData.summary}
      />
      <Card title={t("اقدامات کلیدی و رفتارهای امن", "Key Actions & Safe Habits")} className="glass-card">
        <ol className="stack tight" style={{ margin: 0, paddingInlineStart: 20, lineHeight: 1.6 }}>
          {trData.keyActions.map((a, idx) => (
            <li key={idx}>{a}</li>
          ))}
        </ol>
      </Card>
      {trData.sections.map((s, idx) => (
        <Card key={idx} title={s.heading} className="glass-card">
          <p className="secondary" style={{ lineHeight: 1.65 }}>{s.body}</p>
        </Card>
      ))}
      <Card title={t("خودآزمایی و پرسش تامل‌برانگیز", "Check Yourself")} className="glass-card">
        <p style={{ fontWeight: 600, fontSize: "0.95rem" }}>{trData.checkYourself.question}</p>
        <details className="disclosure" style={{ marginTop: 10 }}>
          <summary style={{ cursor: "pointer", fontWeight: 700, color: "var(--accent)" }}>
            {t("نمایش پاسخ و راهکار مناسب ▾", "Show Answer & Guidance ▾")}
          </summary>
          <p className="secondary" style={{ marginTop: 8, lineHeight: 1.6, background: "var(--surface-2)", padding: 12, borderRadius: 8 }}>
            {trData.checkYourself.answer}
          </p>
        </details>
      </Card>
      {complete.error ? <ErrorNotice error={complete.error} /> : null}
      <div className="row" style={{ marginTop: 12, gap: 10 }}>
        <button className="btn primary" onClick={() => complete.mutate()} disabled={complete.isPending} style={{ fontWeight: 700 }}>
          {next ? t("تکمیل و شروع سناریو ➔", "Complete & Start Scenario ➔") : t("تکمیل آموزش و بازگشت", "Complete & Return")}
        </button>
        <Link className="btn ghost" to="/library">
          {t("بانک سناریوها", "Library")}
        </Link>
        <Link className="btn ghost" to="/history">
          {t("سوابق تمرینات", "History")}
        </Link>
      </div>
    </div>
  );
}

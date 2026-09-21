import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { get, post } from "../../api/client";
import { Card, ChallengeDots, Empty, ErrorNotice, LevelMeter, Loading, OutcomeBadge, PageHeader, TrendBadge, type Level } from "../../components/ui";
import { date, relativeDays } from "../../lib/format";
import { useLanguage } from "../../lib/i18n";
import { cleanExplanationBilingual, SCENARIOS_DICT, SKILLS_DICT, useTaxonomy } from "../../lib/taxonomy";

export interface RecommendationDto {
  id: string;
  createdAt: string;
  primaryRule: string;
  explanation: string;
  reasons: string[];
  focusSkills: Array<{ id: string; name: string }>;
  focusCues: Array<{ id: string; name: string }>;
  scenario: { key: string; title: string; summary: string; domain: string; domainName: string; estimatedMinutes: number; challengeLevel: number };
  trainingModule: { id: string; title: string; durationMinutes: number } | null;
}

interface SkillSummary {
  id: string;
  name: string;
  level: Level;
  levelLabel: string;
  trend: string;
}

interface HomeDto {
  user: { displayName: string };
  recommendation: RecommendationDto | null;
  inProgress: Array<{ sessionId: string; key: string; title: string; startedAt: string }>;
  assignments: Array<{ campaign_id: string; campaign_name: string; ends_at: string | null; key: string; title: string; completed: boolean }>;
  recent: Array<{ sessionId: string; key: string; title: string; completedAt: string; outcome: string }>;
  skillSnapshot: { strengths: SkillSummary[]; developmentAreas: SkillSummary[]; improving: SkillSummary[]; assessedSkills: number; totalSkills: number };
}

const RULE_LABELS_FA: Record<string, string> = {
  R1_REMEDIATION_REASSESSMENT: "تمرین بازآموزی و پیگیری",
  R2_CUE_COMBINATION_PATTERN: "تمرین الگوهای فریب چندگانه",
  R3_WEAK_SKILL: "تقویت مهارت نیازمند ارتقا",
  R4_BASELINE_COVERAGE: "شناخت نقاط قوت و سطح پایه",
  R5_RETENTION_CHECK: "سنجش ماندگاری یادگیری",
  R6_STRETCH: "چالش پیشرفته",
};

const RULE_LABELS_EN: Record<string, string> = {
  R1_REMEDIATION_REASSESSMENT: "Remediation & Follow-up",
  R2_CUE_COMBINATION_PATTERN: "Multi-Cue Combination Practice",
  R3_WEAK_SKILL: "Reinforce Developing Skill",
  R4_BASELINE_COVERAGE: "Baseline & Strength Discovery",
  R5_RETENTION_CHECK: "Retention Check",
  R6_STRETCH: "Advanced Challenge",
};

export function HomePage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { isFa, t } = useLanguage();
  const taxonomy = useTaxonomy();
  const home = useQuery({ queryKey: ["home"], queryFn: () => get<HomeDto>("/learner/home") });
  const start = useMutation({
    mutationFn: (body: { recommendationId: string } | { scenarioKey: string; campaignId?: string }) => post<{ sessionId: string }>("/sessions", body),
    onSuccess: (data) => {
      void queryClient.invalidateQueries({ queryKey: ["home"] });
      navigate(`/practice/${data.sessionId}`);
    },
  });

  if (home.isLoading) return <Loading label={t("در حال بارگذاری صفحه اصلی...", "Loading home page...")} />;
  if (home.error) return <ErrorNotice error={home.error} />;
  const data = home.data!;
  const rec = data.recommendation;
  const openAssignments = data.assignments.filter((a) => !a.completed);

  return (
    <div className={isFa ? "rtl" : "ltr"} style={{ direction: isFa ? "rtl" : "ltr", textAlign: isFa ? "right" : "left" }}>
      <PageHeader
        eyebrow={t("بخش تمرین و یادگیری", "Practice & Learning")}
        title={t(`خوش‌آمدید، ${data.user.displayName}`, `Welcome, ${data.user.displayName}`)}
        description={t(
          "موقعیت‌های شبیه‌سازی‌شده واقعی برای تثبیت عادات امن سایبری. تمرین بعدی بر مبنای سوابق تصمیمات خودتان انتخاب می‌شود.",
          "Realistic, inert simulations to build safe cyber habits. Your next scenario is chosen based on your recent decisions."
        )}
      />
      {start.error ? <ErrorNotice error={start.error} /> : null}

      <div className="grid sidebar-right">
        <div className="stack" style={{ gap: 16 }}>
          {data.inProgress.length > 0 && (
            <div className="callout accent row between" style={{ alignItems: "center" }}>
              <span>
                {t("شما یک سناریوی ناتمام دارید: ", "You have a scenario in progress: ")}
                <strong>{taxonomy.scenarioTitle(data.inProgress[0]!.key, data.inProgress[0]!.title)}</strong>
              </span>
              <Link className="btn primary small" to={`/practice/${data.inProgress[0]!.sessionId}`}>
                {t("ادامه تمرین", "Resume")}
              </Link>
            </div>
          )}

          {rec ? (
            <RecommendationCard rec={rec} onStart={() => start.mutate({ recommendationId: rec.id })} busy={start.isPending} />
          ) : (
            <Card title={t("تمرین بعدی شما", "Your Next Practice")} className="glass-card">
              <Empty>{t("در حال حاضر سناریوی جدیدی برای شما اختصاص نیافته است.", "No practice scenario queued right now.")}</Empty>
            </Card>
          )}

          {openAssignments.length > 0 && (
            <Card title={t("تکالیف محول‌شده توسط تیم امنیت", "Assigned by Your Security Team")} subtitle={t("بخشی از کمپین آگاهی‌بخشی سازمانی", "Part of an organizational campaign")} className="glass-card">
              <div className="stack tight">
                {openAssignments.map((a) => (
                  <div key={`${a.campaign_id}-${a.key}`} className="row between" style={{ padding: "10px 0", borderBottom: "1px solid var(--border)", alignItems: "center" }}>
                    <div>
                      <div style={{ fontWeight: 600 }}>{taxonomy.scenarioTitle(a.key, a.title)}</div>
                      <div className="xsmall muted">
                        {a.campaign_name}
                        {a.ends_at ? ` · ${t(`مهلت تا ${date(a.ends_at)}`, `Due by ${date(a.ends_at)}`)}` : ""}
                      </div>
                    </div>
                    <button className="btn primary small" onClick={() => start.mutate({ scenarioKey: a.key, campaignId: a.campaign_id })} disabled={start.isPending}>
                      {t("شروع کمپین", "Start")}
                    </button>
                  </div>
                ))}
              </div>
            </Card>
          )}

          <Card title={t("تمرینات اخیر", "Recent Practice")} actions={<Link to="/history" className="small" style={{ color: "var(--accent)", fontWeight: 600 }}>{t("مشاهده همه سوابق ←", "View All History →")}</Link>} className="glass-card">
            {data.recent.length === 0 ? (
              <p className="muted small">{t("سناریوهای تکمیل‌شده شما در اینجا نمایش داده خواهند شد.", "Completed scenarios will appear here as you practice.")}</p>
            ) : (
              <div className="stack tight">
                {data.recent.map((r) => (
                  <div key={r.sessionId} className="row between" style={{ padding: "8px 0", borderBottom: "1px solid var(--border)", alignItems: "center" }}>
                    <div>
                      <Link to={`/practice/${r.sessionId}/debrief`} style={{ fontWeight: 600, color: "var(--accent)" }}>
                        {taxonomy.scenarioTitle(r.key, r.title)}
                      </Link>
                      <div className="xsmall muted">{relativeDays(r.completedAt)}</div>
                    </div>
                    <OutcomeBadge outcome={r.outcome} />
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>

        <div className="stack" style={{ gap: 16 }}>
          <Card title={t("شناسنامه مهارت‌های شما", "Your Skill Profile")} actions={<Link to="/profile" className="small" style={{ color: "var(--accent)", fontWeight: 600 }}>{t("مشاهده شناسنامه کامل ←", "View Full Profile →")}</Link>} className="glass-card">
            <SkillSnapshot snapshot={data.skillSnapshot} />
          </Card>
          <HowThisWorks />
        </div>
      </div>
    </div>
  );
}

function RecommendationCard({ rec, onStart, busy }: { rec: RecommendationDto; onStart: () => void; busy: boolean }) {
  const [showWhy, setShowWhy] = useState(false);
  const { isFa, t } = useLanguage();
  const taxonomy = useTaxonomy();
  const ruleLabel = isFa ? (RULE_LABELS_FA[rec.primaryRule] ?? "پیشنهاد هوشمند") : (RULE_LABELS_EN[rec.primaryRule] ?? rec.primaryRule);
  const title = taxonomy.scenarioTitle(rec.scenario.key, rec.scenario.title);
  const summary = taxonomy.scenarioSummary(rec.scenario.key, rec.scenario.summary);

  return (
    <section className="card stack glass-card" style={{ gap: 14, borderTop: "3px solid var(--accent)", padding: 22 }}>
      <div className="row between" style={{ alignItems: "center" }}>
        <span className="grc-tag grc-badge-indigo" style={{ fontWeight: 700 }}>
          {ruleLabel}
        </span>
        <span className="row xsmall muted" style={{ gap: 12, alignItems: "center" }}>
          <span>⏱️ {t(`حدود ${rec.scenario.estimatedMinutes} دقیقه`, `~${rec.scenario.estimatedMinutes} min`)}</span>
          <ChallengeDots level={rec.scenario.challengeLevel} />
        </span>
      </div>
      <div className="stack tight">
        <h2 style={{ fontSize: "1.25rem", fontWeight: 800, margin: 0 }}>
          {title}
        </h2>
        <p className="secondary" style={{ lineHeight: 1.6, margin: "6px 0 0 0" }}>
          {summary}
        </p>
      </div>
      <div className="callout" style={{ background: "var(--surface-2)", borderRadius: 10, padding: 12 }}>
        <div className="xsmall" style={{ fontWeight: 700, color: "var(--accent)", marginBottom: 4 }}>
          {t("💡 چرا این سناریو به شما پیشنهاد شد؟", "💡 Why this scenario?")}
        </div>
        <div style={{ fontSize: "0.9rem", color: "var(--ink-2)", lineHeight: 1.6 }}>
          {cleanExplanationBilingual(rec.explanation, isFa)}
        </div>
      </div>
      {rec.focusSkills.length > 0 && (
        <div className="row xsmall" style={{ gap: 6, flexWrap: "wrap", alignItems: "center" }}>
          <span className="muted" style={{ fontWeight: 600 }}>{t("مهارت‌های تمرکز:", "Focus Skills:")}</span>
          {rec.focusSkills.map((s) => (
            <span key={s.id} className="grc-tag grc-badge-teal">
              🎯 {taxonomy.skillName(s.id)}
            </span>
          ))}
        </div>
      )}
      <div className="row between" style={{ alignItems: "center", borderTop: "1px solid var(--border)", paddingTop: 14 }}>
        <div className="row" style={{ gap: 10 }}>
          {rec.trainingModule ? (
            <>
              <Link className="btn primary" to={`/training/${rec.trainingModule.id}?next=${rec.id}`} style={{ fontWeight: 700 }}>
                {t(`شروع با آموزش کوتاه (${rec.trainingModule.durationMinutes} دقیقه)`, `Start with short training (${rec.trainingModule.durationMinutes} min)`)}
              </Link>
              <button className="btn" onClick={onStart} disabled={busy}>
                {t("مستقیم به سناریو", "Skip to Scenario")}
              </button>
            </>
          ) : (
            <button className="btn primary" onClick={onStart} disabled={busy} style={{ fontWeight: 700, padding: "8px 24px" }}>
              {busy ? t("درحال آماده‌سازی...", "Starting...") : t("شروع سناریو", "Start Scenario")}
            </button>
          )}
        </div>
        <button className="btn ghost small" onClick={() => setShowWhy((v) => !v)} aria-expanded={showWhy}>
          {showWhy
            ? t("بستن تحلیل تخصصی ▲", "Close Decision Engine Log ▲")
            : t("چگونه این سناریو انتخاب شد؟ ▼", "How this was chosen ▼")}
        </button>
      </div>
      {showWhy && <WhyDetails id={rec.id} />}
    </section>
  );
}

interface WhyDto {
  ruleTrace: Array<{ rule: string; matched: boolean; detail: string }>;
  candidateScores: Array<{ scenarioKey: string; score: number; excluded: string | null; factors: Array<{ factor: string; points: number }> }>;
  targetChallenge: number;
  scoringConfigVersion: number;
}

export function WhyDetails({ id }: { id: string }) {
  const { isFa, t } = useLanguage();
  const why = useQuery({ queryKey: ["why", id], queryFn: () => get<WhyDto>(`/learner/recommendations/${id}`) });
  if (why.isLoading) return <Loading label={t("در حال دریافت لاگ تحلیل موتور تطبیقی...", "Loading recommendation trace...")} />;
  if (why.error) return <ErrorNotice error={why.error} />;
  const d = why.data!;
  return (
    <div className="stack" style={{ gap: 12, background: "var(--surface-2)", padding: 14, borderRadius: 10, marginTop: 10 }}>
      <p className="small secondary" style={{ margin: 0, lineHeight: 1.6 }}>
        {t(
          `توصیه‌ها از طریق بررسی گام‌به‌گام و شفاف قوانین استانداردهای آموزشی بدون الگوریتم‌های پنهان تعیین می‌شوند. اولین قاعده‌ای که با سوابق شما مطابقت داشته باشد فعال شده و سناریوی مناسب با سطح چالش هدف (${d.targetChallenge} از ۵) انتخاب می‌گردد.`,
          `Recommendations are computed by evaluating pedagogical rules in priority order with zero hidden algorithms. The first matching rule activates and picks the candidate closest to target challenge (${d.targetChallenge}/5).`
        )}
      </p>
      <ol className="small" style={{ margin: 0, paddingInlineStart: 20 }}>
        {d.ruleTrace.map((tItem, i) => (
          <li key={i} style={{ marginBottom: 6, color: tItem.matched ? "#0d9488" : "var(--ink-muted)" }}>
            <strong>{isFa ? (RULE_LABELS_FA[tItem.rule] ?? tItem.rule) : (RULE_LABELS_EN[tItem.rule] ?? tItem.rule)}</strong>{" "}
            {tItem.matched ? t("← (منطبق و فعال شد)", "← (matched and selected)") : t("— (رد شد)", "— (not met)")}
            <div className="xsmall" style={{ color: "var(--ink-2)", marginTop: 2 }}>{tItem.detail}</div>
          </li>
        ))}
      </ol>
      <details className="disclosure">
        <summary style={{ cursor: "pointer", fontWeight: 600, color: "var(--accent)" }}>
          {t("مشاهده جدول امتیازدهی مقایسه‌ای سناریوها", "View Candidate Scoring Table")}
        </summary>
        <table className="data" style={{ marginTop: 8 }}>
          <thead>
            <tr>
              <th>{t("شناسه سناریو", "Scenario Key")}</th>
              <th>{t("فاکتورها و عوامل امتیازدهی", "Scoring Factors")}</th>
              <th className="num">{t("مجموع امتیاز", "Score")}</th>
            </tr>
          </thead>
          <tbody>
            {d.candidateScores.map((c) => (
              <tr key={c.scenarioKey}>
                <td className="mono">{c.scenarioKey}</td>
                <td className="xsmall">
                  {c.excluded ? (
                    <span className="muted">{t("صرف‌نظر شده: ", "Excluded: ")}{c.excluded}</span>
                  ) : (
                    c.factors.map((f) => `${f.factor} (${f.points > 0 ? "+" : ""}${f.points})`).join(" · ")
                  )}
                </td>
                <td className="num">{c.score}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="xsmall muted" style={{ marginTop: 6 }}>
          {t(`نسخه پیکربندی امتیازدهی: v${d.scoringConfigVersion}`, `Scoring config version: v${d.scoringConfigVersion}`)}
        </p>
      </details>
    </div>
  );
}

function SkillSnapshot({ snapshot }: { snapshot: HomeDto["skillSnapshot"] }) {
  const { isFa, t } = useLanguage();
  const taxonomy = useTaxonomy();
  if (snapshot.assessedSkills === 0) {
    return <p className="small secondary">{t("با انجام چند سناریو، شناسنامه مهارت‌های شما شکل می‌گیرد. در اینجا نمره واحدی مطرح نیست؛ بلکه تصویری واقعی از عادات امنیتی شماست.", "As you practice, your profile will reflect your skills. There is no single score; rather, a profile of habits across different risk areas.")}</p>;
  }
  const section = (title: string, items: SkillSummary[], empty: string) => (
    <div className="stack tight" style={{ marginBottom: 12 }}>
      <h3 className="xsmall" style={{ fontWeight: 700, color: "var(--ink-muted)", margin: "0 0 6px 0" }}>
        {title}
      </h3>
      {items.length === 0 ? (
        <span className="small muted">{empty}</span>
      ) : (
        items.map((s) => (
          <div key={s.id} className="row between" style={{ flexWrap: "nowrap", padding: "3px 0" }}>
            <span className="small" style={{ fontWeight: 500 }}>{taxonomy.skillName(s.id)}</span>
            <LevelMeter level={s.level} compact />
          </div>
        ))
      )}
    </div>
  );
  return (
    <div className="stack">
      {section(t("نقاط قوت برجسته", "Strengths"), snapshot.strengths, t("با تمرین بیشتر نقاط قوت شما نمایان می‌شوند.", "None yet identified."))}
      {section(t("زمینه‌های در اولویت بهبود", "Development Areas"), snapshot.developmentAreas, t("در حال حاضر موردی نیازمند بهبود نیست.", "None currently flagged."))}
      {snapshot.improving.length > 0 && (
        <div className="stack tight">
          <h3 className="xsmall" style={{ fontWeight: 700, color: "var(--ink-muted)", margin: "0 0 6px 0" }}>
            {t("مهارت‌های در حال پیشرفت", "Improving Skills")}
          </h3>
          <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
            {snapshot.improving.map((s) => (
              <span key={s.id} className="row small" style={{ gap: 6 }}>
                {taxonomy.skillName(s.id)} <TrendBadge trend="improving" />
              </span>
            ))}
          </div>
        </div>
      )}
      <p className="xsmall muted" style={{ borderTop: "1px solid var(--border)", paddingTop: 8, marginTop: 4 }}>
        {t(
          `تاکنون ${snapshot.assessedSkills} مهارت از مجموع ${snapshot.totalSkills} مهارت ارزیابی شده است.`,
          `${snapshot.assessedSkills} of ${snapshot.totalSkills} skills assessed so far.`
        )}
      </p>
    </div>
  );
}

function HowThisWorks() {
  const { t } = useLanguage();
  return (
    <details className="card disclosure glass-card">
      <summary style={{ fontWeight: 700, cursor: "pointer" }}>{t("نحوه عملکرد سامانه و داده‌های ثبت‌شده ℹ️", "How this works & your data ℹ️")}</summary>
      <div className="stack small secondary" style={{ marginTop: 10, gap: 8, lineHeight: 1.6 }}>
        <p>{t("• در هر سناریو، تصمیمات و مواردی که قبل از تصمیم بررسی می‌کنید ثبت می‌شوند. این شواهد سازنده شناسنامه مهارت‌های شما هستند.", "• Each scenario records the decision you make and what you inspected before deciding. These observations update your skill profile.")}</p>
        <p>{t("• سناریوی بعدی بر مبنای قواعد منطقی شفاف انتخاب می‌شود و همیشه دلیل پیشنهاد آن قابل مشاهده است.", "• Next scenarios are chosen by clear, explainable rules. You can always see why a scenario was recommended.")}</p>
        <p>{t("• مدیران صرفاً الگوهای تجمیعی دپارتمان را می‌بینند. نتایج برای توانمندسازی و آموزش است، نه رتبه‌بندی یا سرزنش.", "• Leaders only see aggregate patterns across groups. Data is used for training and resilience, never for punitive ranking.")}</p>
        <p>{t("• سناریوها کاملاً شبیه‌سازی هستند: لینک‌ها باز نمی‌شوند و داده‌ای به خارج ارسال نمی‌گردد.", "• All scenarios are inert simulations: links do not navigate, and no credentials are sent anywhere.")}</p>
      </div>
    </details>
  );
}

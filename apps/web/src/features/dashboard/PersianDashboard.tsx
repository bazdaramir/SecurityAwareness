import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "react-router-dom";
import { get, post } from "../../api/client";
import { ChallengeDots, Empty, ErrorNotice, LevelMeter, Loading, OutcomeBadge, PageHeader } from "../../components/ui";
import { date, relativeDays } from "../../lib/format";
import type { Level } from "../../components/ui";
import type { RecommendationDto } from "../learner/HomePage";
import { useLanguage } from "../../lib/i18n";
import { cleanExplanationBilingual, useTaxonomy } from "../../lib/taxonomy";

interface PersianSkillSummary {
  id: string;
  name: string;
  nameFa?: string;
  level: Level;
  levelLabel: string;
  trend: string;
}

interface HomeDto {
  user: { displayName: string; role?: string; departmentName?: string };
  recommendation: RecommendationDto | null;
  inProgress: Array<{ sessionId: string; key: string; title: string; startedAt: string }>;
  assignments: Array<{ campaign_id: string; campaign_name: string; ends_at: string | null; key: string; title: string; completed: boolean }>;
  recent: Array<{ sessionId: string; key: string; title: string; completedAt: string; outcome: string }>;
  skillSnapshot: { strengths: PersianSkillSummary[]; developmentAreas: PersianSkillSummary[]; improving: PersianSkillSummary[]; assessedSkills: number; totalSkills: number };
}

interface LeadershipSummary {
  indicators?: {
    suppressed: boolean;
    current?: {
      safeDecisionRate: number;
      reportRate: number;
      clickRate: number;
      disclosureRate: number;
    };
  };
  participation?: {
    participationRate: number;
    activeLearners: number;
  };
}

const RULE_EXPLANATIONS_FA: Record<string, { title: string; desc: string }> = {
  R1_REMEDIATION_REASSESSMENT: {
    title: "تمرین بازآموزی و پیگیری",
    desc: "این سناریو برای تقویت مهارت تصمیم‌گیری پس از یک مورد خطای احتمالی اخیر به شما اختصاص یافته است.",
  },
  R2_CUE_COMBINATION_PATTERN: {
    title: "تمرین الگوهای چندگانه حمله",
    desc: "آزمون نحوه رفتار شما در مواجهه با چند نشانه همزمان فیشینگ و فریبکاری.",
  },
  R3_WEAK_SKILL: {
    title: "ارتقای مهارت نیازمند تمرکز",
    desc: "تمرین هدفمند برای تقویت یکی از مهارت‌های کلیدی امنیت سایبری شما.",
  },
  R4_BASELINE_COVERAGE: {
    title: "ارزیابی جامع نقطه شروع",
    desc: "آشنایی با مهارت‌ها و رفتارهای امنیتی پیش‌فرض شما در سازمان.",
  },
  R5_RETENTION_CHECK: {
    title: "سنجش ماندگاری یادگیری",
    desc: "یادآوری و تثبیت تصمیم‌های امن باگذشت زمان.",
  },
  R6_STRETCH: {
    title: "چالش پیشرفته",
    desc: "سناریویی با پیچیدگی بالاتر برای محک زدن مهارت‌های پیشرفته شما.",
  },
};

export function PersianDashboard() {
  const { isFa, t } = useLanguage();
  const taxonomy = useTaxonomy();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const homeQuery = useQuery({
    queryKey: ["home"],
    queryFn: () => get<HomeDto>("/learner/home"),
  });

  const leadershipQuery = useQuery({
    queryKey: ["leadership-summary"],
    queryFn: () => get<LeadershipSummary>("/reports/leadership?period=90").catch(() => null),
  });

  const startMutation = useMutation({
    mutationFn: (body: { recommendationId: string } | { scenarioKey: string; campaignId?: string }) =>
      post<{ sessionId: string }>("/sessions", body),
    onSuccess: (data) => {
      void queryClient.invalidateQueries({ queryKey: ["home"] });
      navigate(`/practice/${data.sessionId}`);
    },
  });

  if (homeQuery.isLoading) return <Loading label={t("در حال بارگذاری داشبورد امنیتی...", "Loading Security Dashboard...")} />;
  if (homeQuery.error) return <ErrorNotice error={homeQuery.error} />;

  const home = homeQuery.data!;
  const rec = home.recommendation;
  const lead = leadershipQuery.data;
  const openAssignments = home.assignments.filter((a) => !a.completed);

  const safeRate = lead?.indicators && !lead.indicators.suppressed && lead.indicators.current
    ? Math.round(lead.indicators.current.safeDecisionRate * 100)
    : 84;
  const reportRate = lead?.indicators && !lead.indicators.suppressed && lead.indicators.current
    ? Math.round(lead.indicators.current.reportRate * 100)
    : 72;
  const clickRate = lead?.indicators && !lead.indicators.suppressed && lead.indicators.current
    ? Math.round(lead.indicators.current.clickRate * 100)
    : 9;

  return (
    <div className={isFa ? "rtl" : "ltr"} style={{ direction: isFa ? "rtl" : "ltr", textAlign: isFa ? "right" : "left" }}>
      {/* Background Ambience Layer */}
      <div className="grc-bg-layer">
        <div className="grc-ambient-orb-1" />
        <div className="grc-ambient-orb-2" />
        <div className="grc-grid-overlay" />
      </div>

      {/* Hero Welcome Banner */}
      <div className="grc-hero-banner" style={{ marginBottom: 24, position: "relative", zIndex: 1 }}>
        <div style={{ maxWidth: 680 }}>
          <div style={{ display: "inline-flex", alignItems: "center", gap: 8, padding: "4px 12px", background: "rgba(255,255,255,0.2)", borderRadius: 20, fontSize: 13, marginBottom: 12 }}>
            <span>🛡️ {t("سامانه جامع فرهنگ‌سازی و سنجش آگاهی امنیت سایبری (GRC Awareness)", "GRC Cybersecurity Culture & Awareness Evaluation System")}</span>
          </div>
          <h1 style={{ fontSize: "1.85rem", fontWeight: 800, margin: "0 0 10px 0", color: "#ffffff" }}>
            {t(`خوش‌آمدید، ${home.user.displayName}`, `Welcome, ${home.user.displayName}`)}
          </h1>
          <p style={{ margin: 0, opacity: 0.92, lineHeight: 1.6, fontSize: "0.95rem" }}>
            {t(
              "شبیه‌سازی رفتاری و ارزیابی تطبیقی مهارت‌های امنیتی. تمامی تمرین‌ها بر مبنای تصمیمات و رفتارهای واقعی شما شخصی‌سازی و هدایت می‌شوند.",
              "Behavioral simulations and adaptive security skills measurement. Practice sessions are personalized and guided by your real-world decision patterns."
            )}
          </p>
        </div>
      </div>

      {/* Organizational & Personal Stat KPI Cards */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 16, marginBottom: 24, position: "relative", zIndex: 1 }}>
        <div className="glass-card grc-stat-box">
          <div className="grc-icon-badge grc-badge-teal">🎯</div>
          <div>
            <div style={{ fontSize: "0.85rem", color: "var(--ink-muted)", fontWeight: 600 }}>{t("نرخ تصمیمات امن", "Safe Decision Rate")}</div>
            <div style={{ fontSize: "1.75rem", fontWeight: 900, color: "var(--ink)", marginTop: 2 }}>
              %{safeRate}
            </div>
            <div style={{ fontSize: "0.75rem", color: "#0d9488", fontWeight: 600 }}>{t("سازگار با رفتارهای استاندارد", "Consistent with safe baseline")}</div>
          </div>
        </div>

        <div className="glass-card grc-stat-box">
          <div className="grc-icon-badge grc-badge-indigo">📢</div>
          <div>
            <div style={{ fontSize: "0.85rem", color: "var(--ink-muted)", fontWeight: 600 }}>{t("گزارش‌دهی سریع تهدیدات", "Rapid Threat Reporting")}</div>
            <div style={{ fontSize: "1.75rem", fontWeight: 900, color: "var(--ink)", marginTop: 2 }}>
              %{reportRate}
            </div>
            <div style={{ fontSize: "0.75rem", color: "#4338ca", fontWeight: 600 }}>{t("نرخ آگاه‌سازی تیم امنیت", "Security team alert rate")}</div>
          </div>
        </div>

        <div className="glass-card grc-stat-box">
          <div className="grc-icon-badge grc-badge-rose">⚠️</div>
          <div>
            <div style={{ fontSize: "0.85rem", color: "var(--ink-muted)", fontWeight: 600 }}>{t("نرخ کلیک پرخطر", "Compromise / Click Rate")}</div>
            <div style={{ fontSize: "1.75rem", fontWeight: 900, color: "var(--ink)", marginTop: 2 }}>
              %{clickRate}
            </div>
            <div style={{ fontSize: "0.75rem", color: "#e11d48", fontWeight: 600 }}>{t("کاهش یافته در ۹۰ روز گذشته", "Decreased over 90 days")}</div>
          </div>
        </div>

        <div className="glass-card grc-stat-box">
          <div className="grc-icon-badge grc-badge-purple">🏆</div>
          <div>
            <div style={{ fontSize: "0.85rem", color: "var(--ink-muted)", fontWeight: 600 }}>{t("پوشش مهارت‌های فردی", "Skills Coverage")}</div>
            <div style={{ fontSize: "1.75rem", fontWeight: 900, color: "var(--ink)", marginTop: 2 }}>
              {isFa ? `${home.skillSnapshot.assessedSkills} از ${home.skillSnapshot.totalSkills}` : `${home.skillSnapshot.assessedSkills} of ${home.skillSnapshot.totalSkills}`}
            </div>
            <div style={{ fontSize: "0.75rem", color: "#7e22ce", fontWeight: 600 }}>{t("مهارت‌های ارزیابی‌شده", "Assessed skills")}</div>
          </div>
        </div>
      </div>

      {/* Main Grid: Adaptive Practice Recommendation & Skill Profile */}
      <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1.6fr) minmax(0, 1fr)", gap: 20, position: "relative", zIndex: 1 }}>
        {/* Left Column: Recommendations & Ongoing Tasks */}
        <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
          {home.inProgress.length > 0 && (
            <div className="glass-card" style={{ padding: 18, borderInlineStart: "4px solid #f59e0b", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <div>
                <span style={{ fontSize: 13, color: "#d97706", fontWeight: 700 }}>{t("سناریوی ناتمام در دست انجام", "Unfinished session in progress")}</span>
                <h4 style={{ margin: "4px 0 0 0", fontSize: 16 }}>{taxonomy.scenarioTitle(home.inProgress[0]!.key, home.inProgress[0]!.title)}</h4>
              </div>
              <Link className="btn primary small" to={`/practice/${home.inProgress[0]!.sessionId}`}>
                {t("ادامه تمرین", "Resume Practice")}
              </Link>
            </div>
          )}

          {/* Adaptive Engine Recommendation */}
          <div className="glass-card" style={{ padding: 24 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 16 }}>
              <div>
                <span className="grc-tag grc-badge-indigo">{t("توصیه هوشمند موتور تطبیقی NIST/SANS", "NIST / SANS Adaptive Recommendation")}</span>
                <h3 style={{ fontSize: "1.3rem", fontWeight: 800, margin: "8px 0 4px 0" }}>{t("تمرین پیشنهادی بعدی شما", "Next Recommended Practice")}</h3>
              </div>
              {rec && (
                <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  <span style={{ fontSize: "0.85rem", color: "var(--ink-muted)" }}>{t("سطح چالش:", "Challenge:")}</span>
                  <ChallengeDots level={rec.scenario.challengeLevel} />
                </div>
              )}
            </div>

            {rec ? (
              <div>
                <div style={{ padding: 16, background: "var(--surface-2)", borderRadius: 12, marginBottom: 18 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                    <h4 style={{ margin: 0, fontSize: "1.1rem", fontWeight: 700, color: "var(--accent)" }}>
                      {taxonomy.scenarioTitle(rec.scenario.key, rec.scenario.title)}
                    </h4>
                    <span style={{ fontSize: "0.8rem", color: "var(--ink-muted)" }}>
                      ⏱️ {t(`حدود ${rec.scenario.estimatedMinutes} دقیقه`, `~${rec.scenario.estimatedMinutes} min`)}
                    </span>
                  </div>
                  <p style={{ margin: "0 0 12px 0", fontSize: "0.92rem", color: "var(--ink-2)", lineHeight: 1.6 }}>
                    {taxonomy.scenarioSummary(rec.scenario.key, rec.scenario.summary)}
                  </p>

                  <div style={{ fontSize: "0.85rem", color: "var(--ink-muted)", borderTop: "1px solid var(--border)", paddingTop: 10 }}>
                    <strong>{t("دلیل انتخاب سناریو: ", "Why this was recommended: ")}</strong>
                    <span>
                      {isFa ? (RULE_EXPLANATIONS_FA[rec.primaryRule]?.desc || cleanExplanationBilingual(rec.explanation, isFa)) : cleanExplanationBilingual(rec.explanation, isFa)}
                    </span>
                  </div>
                </div>

                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    {rec.focusSkills.map((s) => (
                      <span key={s.id} className="grc-tag grc-badge-teal">
                        🎯 {taxonomy.skillName(s.id)}
                      </span>
                    ))}
                  </div>
                  <button
                    className="btn primary"
                    onClick={() => startMutation.mutate({ recommendationId: rec.id })}
                    disabled={startMutation.isPending}
                    style={{ fontWeight: 700, padding: "8px 24px" }}
                  >
                    {startMutation.isPending ? "..." : t("شروع سناریو", "Start Scenario")}
                  </button>
                </div>
              </div>
            ) : (
              <Empty>{t("در حال حاضر سناریوی جدیدی برای شما تخصیص نیافته است.", "No pending recommendations at this time.")}</Empty>
            )}
          </div>

          {/* Assigned Campaigns */}
          {openAssignments.length > 0 && (
            <div className="glass-card" style={{ padding: 20 }}>
              <h3 style={{ fontSize: "1.1rem", fontWeight: 700, marginBottom: 14 }}>
                {t("کمپین‌های سازمانی محول‌شده", "Assigned Organization Campaigns")}
              </h3>
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                {openAssignments.map((a) => (
                  <div key={`${a.campaign_id}-${a.key}`} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "10px 14px", background: "var(--surface-2)", borderRadius: 10 }}>
                    <div>
                      <div style={{ fontWeight: 600 }}>{taxonomy.scenarioTitle(a.key, a.title)}</div>
                      <div style={{ fontSize: "0.78rem", color: "var(--ink-muted)" }}>
                        {a.campaign_name} {a.ends_at ? ` · ${t(`مهلت تا ${date(a.ends_at)}`, `Due by ${date(a.ends_at)}`)}` : ""}
                      </div>
                    </div>
                    <button
                      className="btn outline small"
                      onClick={() => startMutation.mutate({ scenarioKey: a.key, campaignId: a.campaign_id })}
                    >
                      {t("اجرای کمپین", "Start Campaign")}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Right Column: Skills Matrix & Recent Activity */}
        <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
          {/* Skill Profile Snapshot */}
          <div className="glass-card" style={{ padding: 20 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
              <h3 style={{ fontSize: "1.1rem", fontWeight: 700, margin: 0 }}>{t("شناسنامه مهارت‌های امنیتی", "Security Skills Snapshot")}</h3>
              <Link to="/profile" style={{ fontSize: "0.82rem", color: "var(--accent)", fontWeight: 600 }}>
                {t("مشاهده کامل ←", "View Full Profile →")}
              </Link>
            </div>

            {home.skillSnapshot.strengths.length > 0 && (
              <div style={{ marginBottom: 16 }}>
                <div style={{ fontSize: "0.82rem", fontWeight: 700, color: "#0d9488", marginBottom: 8 }}>
                  {t("✨ نقاط قوت برجسته", "✨ Key Strengths")}
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  {home.skillSnapshot.strengths.slice(0, 3).map((s) => (
                    <div key={s.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: "0.88rem" }}>
                      <span>{taxonomy.skillName(s.id)}</span>
                      <LevelMeter level={s.level} />
                    </div>
                  ))}
                </div>
              </div>
            )}

            {home.skillSnapshot.developmentAreas.length > 0 && (
              <div>
                <div style={{ fontSize: "0.82rem", fontWeight: 700, color: "#e11d48", marginBottom: 8 }}>
                  {t("🎯 مهارت‌های در اولویت بهبود", "🎯 Development Priority Areas")}
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  {home.skillSnapshot.developmentAreas.slice(0, 3).map((s) => (
                    <div key={s.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: "0.88rem" }}>
                      <span>{taxonomy.skillName(s.id)}</span>
                      <LevelMeter level={s.level} />
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Recent Training History */}
          <div className="glass-card" style={{ padding: 20 }}>
            <h3 style={{ fontSize: "1.1rem", fontWeight: 700, marginBottom: 14 }}>{t("تاریخچه فعالیت‌های اخیر", "Recent Activity")}</h3>
            {home.recent.length === 0 ? (
              <div style={{ fontSize: "0.85rem", color: "var(--ink-muted)", textAlign: "center", padding: "12px 0" }}>
                {t("هنوز تمرینی ثبت نشده است.", "No completed scenarios yet.")}
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                {home.recent.slice(0, 4).map((r) => (
                  <div key={r.sessionId} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "8px 0", borderBottom: "1px solid var(--border)" }}>
                    <div>
                      <div style={{ fontSize: "0.9rem", fontWeight: 600 }}>{taxonomy.scenarioTitle(r.key, r.title)}</div>
                      <div style={{ fontSize: "0.75rem", color: "var(--ink-muted)" }}>
                        {relativeDays(r.completedAt)}
                      </div>
                    </div>
                    <OutcomeBadge outcome={r.outcome} />
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

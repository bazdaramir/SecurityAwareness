import type { PublicSessionView } from "@awareness/domain";
import type { ReactNode } from "react";
import { ClassificationBadge } from "../../components/ui";
import { Artifact } from "./Artifact";
import { useLanguage } from "../../lib/i18n";

const INSPECT_VERBS_FA: Record<string, string> = {
  sender: "بررسی مشخصات و دامنه فرستنده",
  link: "بررسی پیش‌نمایش و مقصد پیوند",
  attachment: "بررسی نوع و پسوند فایل پیوست",
  header: "بررسی سربرگ و جزئیات پیام",
  caller: "بررسی هویت و شماره تماس‌گیرنده",
  url: "بررسی آدرس و دامنه وب‌سایت",
  request: "تامل درباره ماهیت و اضطرار درخواست",
};

const INSPECT_VERBS_EN: Record<string, string> = {
  sender: "Inspect sender & domain",
  link: "Inspect link destination",
  attachment: "Inspect attachment details",
  header: "Inspect message headers",
  caller: "Inspect caller identity",
  url: "Inspect website URL",
  request: "Reflect on request nature & urgency",
};

export type PlayerCommand = { type: "inspect"; inspectableId: string } | { type: "select_option"; optionId: string } | { type: "continue" };

/**
 * Presentational scenario player shared by the learner experience (server-authoritative) and the
 * Studio preview (client-side engine). It only ever receives the public view.
 */
export function ScenarioPlayer({ view, onCommand, busy, endActions, skillName }: {
  view: PublicSessionView;
  onCommand: (command: PlayerCommand) => void;
  busy: boolean;
  endActions?: ReactNode;
  skillName?: (id: string) => string;
}) {
  const { isFa, t } = useLanguage();
  const step = view.step;
  const inspectVerbs = isFa ? INSPECT_VERBS_FA : INSPECT_VERBS_EN;

  return (
    <div className={`stack ${isFa ? "rtl" : "ltr"}`} style={{ direction: isFa ? "rtl" : "ltr", textAlign: isFa ? "right" : "left", gap: 20 }}>
      <div className="callout glass-card" style={{ borderInlineStart: "4px solid var(--accent)", padding: "14px 18px" }}>
        {view.scenario.context.role && (
          <strong style={{ color: "var(--accent)" }}>
            {t("نقش شما در سناریو: ", "Your role: ")}{view.scenario.context.role}.{" "}
          </strong>
        )}
        <span>{view.scenario.context.setting}</span>
      </div>

      {view.end ? (
        <section className="card stack glass-card" style={{ maxWidth: 760, padding: 24 }} aria-live="polite">
          <span className={`badge ${view.end.outcome === "secure" ? "good" : view.end.outcome === "compromised" ? "critical" : "warning"}`} style={{ alignSelf: "flex-start", fontSize: "0.85rem", padding: "4px 12px" }}>
            {view.end.outcome === "secure"
              ? t("✓ اقدام امن و موفق", "✓ Secure Outcome")
              : view.end.outcome === "compromised"
              ? t("✕ اقدام پرخطر و نفوذ", "✕ Compromised Outcome")
              : view.end.outcome === "contained"
              ? t("◐ مهارشده و نسبتاً امن", "◐ Contained Outcome")
              : t("نتیجه سناریو", "Scenario Outcome")}
          </span>
          <h2 style={{ fontSize: "1.3rem", fontWeight: 800, color: "var(--ink)", margin: "6px 0" }}>{view.end.title}</h2>
          <p className="secondary" style={{ lineHeight: 1.7, fontSize: "0.95rem" }}>{view.end.summary}</p>
          <div className="row" style={{ marginTop: 14, gap: 12 }}>{endActions}</div>
        </section>
      ) : step ? (
        <div className="grid player-grid" style={{ gap: 24 }}>
          <div style={{ minWidth: 0 }}>
            <Artifact artifact={step.artifact} />
          </div>
          <aside className="stack player-aside" style={{ gap: 16 }}>
            {view.feedback ? (
              <FeedbackPanel feedback={view.feedback} onContinue={() => onCommand({ type: "continue" })} busy={busy} skillName={skillName} />
            ) : (
              <>
                {step.inspectables.length > 0 && (
                  <section className="card stack tight glass-card" style={{ padding: 18 }}>
                    <h3 className="small" style={{ fontWeight: 700, color: "var(--ink)" }}>
                      {t("🔍 پیش از تصمیم‌گیری بررسی کنید:", "🔍 Inspect Before Deciding:")}
                    </h3>
                    <p className="xsmall muted" style={{ margin: "0 0 6px 0" }}>
                      {t("بررسی اختیاری است؛ همانند آنچه در پیام‌های واقعی انجام می‌دهید.", "Inspection is optional, just like in real communications.")}
                    </p>
                    {step.inspectables.map((i) => (
                      <div key={i.id} className="stack tight" style={{ gap: 4 }}>
                        {i.revealed ? (
                          <div className="callout small" style={{ padding: "10px 12px", background: "var(--surface-2)", borderRadius: 8 }}>
                            <div className="xsmall muted" style={{ fontWeight: 700, marginBottom: 2 }}>
                              {i.label}
                            </div>
                            <div style={{ fontWeight: 600, color: "var(--ink)", direction: "ltr", textAlign: isFa ? "right" : "left" }}>
                              {i.reveals}
                            </div>
                          </div>
                        ) : (
                          <button
                            className="btn small"
                            style={{ justifyContent: "flex-start", textAlign: isFa ? "right" : "left", whiteSpace: "normal", padding: "8px 12px", fontWeight: 600 }}
                            disabled={busy}
                            onClick={() => onCommand({ type: "inspect", inspectableId: i.id })}
                          >
                            🔍 {inspectVerbs[i.kind] ?? t("بررسی", "Inspect")}: <span style={{ color: "var(--accent)" }}>{i.label}</span>
                          </button>
                        )}
                      </div>
                    ))}
                  </section>
                )}

                <section className="card stack glass-card" style={{ padding: 20 }}>
                  <h3 style={{ fontSize: "1.05rem", fontWeight: 800, color: "var(--ink)", marginBottom: 8 }}>{step.prompt}</h3>
                  <div className="stack tight" role="group" aria-label={t("گزینه‌های تصمیم‌گیری", "Decision Options")} style={{ gap: 10 }}>
                    {step.options.map((o) => (
                      <button
                        key={o.id}
                        className="btn"
                        style={{
                          justifyContent: "flex-start",
                          textAlign: isFa ? "right" : "left",
                          whiteSpace: "normal",
                          padding: "12px 16px",
                          fontWeight: 600,
                          lineHeight: 1.5,
                          borderRadius: 10,
                          background: "var(--surface)",
                          borderColor: "var(--border)",
                          boxShadow: "0 2px 6px rgba(0,0,0,0.03)",
                        }}
                        disabled={busy}
                        onClick={() => onCommand({ type: "select_option", optionId: o.id })}
                      >
                        {o.label}
                      </button>
                    ))}
                  </div>
                </section>
              </>
            )}
          </aside>
        </div>
      ) : null}
    </div>
  );
}

function FeedbackPanel({ feedback, onContinue, busy, skillName }: {
  feedback: NonNullable<PublicSessionView["feedback"]>;
  onContinue: () => void;
  busy: boolean;
  skillName?: (id: string) => string;
}) {
  const { t, isFa } = useLanguage();
  const f = feedback.content;

  return (
    <section
      className="card stack glass-card"
      aria-live="polite"
      style={{
        padding: 20,
        borderTop: `4px solid ${feedback.classification === "safe" ? "#0d9488" : feedback.classification === "unsafe" ? "var(--danger)" : "var(--warning)"}`,
        direction: isFa ? "rtl" : "ltr",
        textAlign: isFa ? "right" : "left",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <ClassificationBadge classification={feedback.classification} />
      </div>

      <div className="xsmall muted" style={{ fontWeight: 600 }}>
        {t("تصمیم انتخابی شما: ", "Your chosen action: ")}
        <strong style={{ color: "var(--ink)" }}>«{feedback.optionLabel}»</strong>
      </div>
      <div className="stack tight" style={{ marginTop: 6 }}>
        <h4 className="small" style={{ fontWeight: 700, color: "var(--ink)" }}>
          {t("چه اتفاقی رخ داد؟", "What happened?")}
        </h4>
        <p className="small" style={{ lineHeight: 1.6 }}>{f.whatHappened}</p>
      </div>
      <div className="stack tight" style={{ marginTop: 6 }}>
        <h4 className="small" style={{ fontWeight: 700, color: "var(--ink)" }}>
          {t("چرا این موضوع اهمیت دارد؟", "Why does it matter?")}
        </h4>
        <p className="small" style={{ lineHeight: 1.6 }}>{f.why}</p>
      </div>
      {f.signals.length > 0 && (
        <div className="stack tight" style={{ marginTop: 6 }}>
          <h4 className="small" style={{ fontWeight: 700, color: "var(--ink)" }}>
            {t("نشانه‌ها و سرنخ‌های موجود در سناریو:", "Signals and cues present:")}
          </h4>
          <ul className="small" style={{ margin: 0, paddingInlineStart: 18, lineHeight: 1.6 }}>
            {f.signals.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ul>
        </div>
      )}
      <div className="callout accent small" style={{ borderInlineStart: "3px solid var(--accent)", padding: "10px 14px", marginTop: 8 }}>
        <strong style={{ color: "var(--accent)" }}>{t("توصیه برای نوبت بعد: ", "Guidance for next time: ")}</strong>
        <span>{f.nextTime}</span>
      </div>
      {f.reinforcedSkills.length > 0 && skillName && (
        <div className="row xsmall" style={{ marginTop: 6, gap: 6 }}>
          <span className="muted" style={{ fontWeight: 600 }}>{t("مهارت‌های تقویت‌شده:", "Reinforced skills:")}</span>
          {f.reinforcedSkills.map((s) => (
            <span key={s} className="grc-tag grc-badge-teal" style={{ fontSize: "0.7rem" }}>
              {skillName(s)}
            </span>
          ))}
        </div>
      )}
      <button className="btn primary" onClick={onContinue} disabled={busy} autoFocus style={{ marginTop: 12, padding: "10px 16px", fontWeight: 700 }}>
        {t("ادامه سناریو ➔", "Continue ➔")}
      </button>
    </section>
  );
}


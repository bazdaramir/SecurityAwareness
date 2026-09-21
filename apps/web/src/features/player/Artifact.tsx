import type { PublicArtifact } from "@awareness/domain";
import type { CSSProperties, ReactNode } from "react";
import { useLanguage } from "../../lib/i18n";

const ARTIFACT_TYPE_LABELS_FA: Record<string, string> = {
  email: "شبیه‌سازی پست الکترونیک (Email)",
  sms: "شبیه‌سازی پیامک تلفن همراه (SMS)",
  call: "مکالمه صوتی تلفنی (Phone Call)",
  chat: "پیام‌رسان سازمانی (Internal Chat)",
  mfa_prompt: "اعلان تایید دو مرحله‌ای (MFA Push Prompt)",
  web_page: "مرورگر و صفحه وب (Web Browser)",
  narrative: "شرح موقعیت و رخداد (Situation)",
  file_share: "سامانه اشتراک فایل (File Sharing)",
};

const ARTIFACT_TYPE_LABELS_EN: Record<string, string> = {
  email: "Email Simulation",
  sms: "SMS Simulation",
  call: "Phone Call Simulation",
  chat: "Internal Chat Simulation",
  mfa_prompt: "MFA Push Prompt",
  web_page: "Web Browser",
  narrative: "Situation Briefing",
  file_share: "File Sharing Portal",
};

/**
 * Realistic but inert renderings of scenario artifacts. Safety by construction:
 * - links are plain text (never <a>), so nothing navigates;
 * - no input elements exist, so nothing can be typed or captured;
 * - all content is rendered as React text (escaped), never as HTML.
 */
export function Artifact({ artifact }: { artifact: PublicArtifact }) {
  const { isFa, t } = useLanguage();
  const typeLabels = isFa ? ARTIFACT_TYPE_LABELS_FA : ARTIFACT_TYPE_LABELS_EN;

  switch (artifact.type) {
    case "email":
      return (
        <Frame label={typeLabels.email}>
          <div style={{ padding: "16px 20px", borderBottom: "1px solid var(--border)" }} className="stack tight">
            {artifact.banner && (
              <div className="xsmall" style={{ background: "var(--warning-soft)", color: "var(--warning-ink)", padding: "4px 10px", borderRadius: 6, alignSelf: "flex-start", fontWeight: 600 }}>
                ⚠️ {artifact.banner}
              </div>
            )}
            <h2 style={{ fontSize: "1.15rem", fontWeight: 700, color: "var(--ink)" }}>{artifact.subject}</h2>
            <div className="row between" style={{ alignItems: "flex-start" }}>
              <div className="row" style={{ flexWrap: "nowrap", gap: 10 }}>
                <Avatar name={artifact.from.name} />
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 700 }}>{artifact.from.name}</div>
                  <div className="xsmall muted mono" style={{ wordBreak: "break-all", direction: "ltr", textAlign: isFa ? "right" : "left" }}>
                    &lt;{artifact.from.address}&gt;
                  </div>
                  <div className="xsmall muted">{t("به: ", "To: ")}{artifact.to}</div>
                </div>
              </div>
              <span className="xsmall muted">{artifact.receivedAt}</span>
            </div>
          </div>
          <div style={{ padding: "18px 20px", background: "var(--surface)" }} className="stack">
            {artifact.body.map((p, i) => (
              <p key={i} style={{ whiteSpace: "pre-wrap", lineHeight: 1.65, fontSize: "0.92rem" }}>
                {p}
              </p>
            ))}
            {artifact.links.map((l) => (
              <InertLink key={l.id} text={l.text} />
            ))}
            {artifact.attachments.length > 0 && (
              <div className="row" style={{ marginTop: 8 }}>
                {artifact.attachments.map((a) => (
                  <Attachment key={a.id} filename={a.filename} meta={`${a.fileType} · ${a.sizeKb} ${t("کیلوبایت", "KB")}`} />
                ))}
              </div>
            )}
          </div>
        </Frame>
      );

    case "sms":
      return (
        <Phone title={artifact.sender}>
          {artifact.messages.map((m, i) => (
            <Bubble key={i} side="left" meta={m.at}>
              {m.text}
            </Bubble>
          ))}
        </Phone>
      );

    case "call":
      return (
        <Frame label={typeLabels.call}>
          <div style={{ padding: 20, textAlign: "center", borderBottom: "1px solid var(--border)", background: "var(--surface-2)" }} className="stack tight">
            <div style={{ margin: "0 auto" }}>
              <Avatar name={artifact.caller.name} size={54} />
            </div>
            <strong style={{ fontSize: "1rem" }}>{artifact.caller.name}</strong>
            <span className="small muted">{artifact.caller.claimedRole}</span>
            <span className="xsmall muted mono" style={{ direction: "ltr" }}>{artifact.caller.number}</span>
          </div>
          <div style={{ padding: 18 }} className="stack tight">
            {artifact.transcript.map((line, i) => (
              <Bubble key={i} side={line.speaker === "you" ? "right" : "left"} meta={line.speaker === "you" ? t("شما", "You") : artifact.caller.name}>
                {line.text}
              </Bubble>
            ))}
          </div>
        </Frame>
      );

    case "chat":
      return (
        <Frame label={`${artifact.platform}${artifact.channel ? ` · ${t(`کانال ${artifact.channel}`, `#${artifact.channel}`)}` : ""}`}>
          <div style={{ padding: 18 }} className="stack">
            {artifact.messages.map((m, i) => (
              <div key={i} className="row" style={{ alignItems: "flex-start", flexWrap: "nowrap", gap: 10 }}>
                <Avatar name={m.author} />
                <div className="stack tight" style={{ gap: 3, flex: 1 }}>
                  <div className="small">
                    <strong>{m.author}</strong> <span className="xsmall muted">{m.at}</span>
                  </div>
                  <p style={{ lineHeight: 1.6 }}>{m.text}</p>
                </div>
              </div>
            ))}
            {artifact.links.map((l) => (
              <InertLink key={l.id} text={l.text} />
            ))}
            {artifact.attachments.map((a) => (
              <Attachment key={a.id} filename={a.filename} meta={`${a.fileType} · ${a.sizeKb} ${t("کیلوبایت", "KB")}`} />
            ))}
          </div>
        </Frame>
      );

    case "mfa_prompt":
      return (
        <Phone title={artifact.app}>
          <div className="stack" style={{ background: "var(--surface)", borderRadius: 14, padding: 16, border: "1px solid var(--border)", gap: 12 }}>
            <div className="row between xsmall muted">
              <span>{artifact.app}</span>
              <span>{artifact.at}</span>
            </div>
            <strong style={{ fontSize: "0.95rem" }}>{artifact.note ?? t("آیا درخواست ورود را تایید می‌کنید؟", "Approve sign-in request?")}</strong>
            <dl className="kv">
              <dt>{t("موقعیت مکانی", "Location")}</dt>
              <dd>{artifact.location}</dd>
              <dt>{t("نوع دستگاه", "Device")}</dt>
              <dd>{artifact.device}</dd>
            </dl>
            {artifact.requestCount > 1 && (
              <span className="badge warning">
                ⚠️ {t(`${artifact.requestCount} درخواست ورود پی‌درپی دریافت شد`, `${artifact.requestCount} consecutive sign-in requests received`)}
              </span>
            )}
            <div className="row" aria-hidden style={{ opacity: 0.6, marginTop: 4 }}>
              <span className="btn small danger" style={{ flex: 1, pointerEvents: "none" }}>
                {t("رد کردن (Deny)", "Deny")}
              </span>
              <span className="btn small primary" style={{ flex: 1, pointerEvents: "none" }}>
                {t("تایید (Approve)", "Approve")}
              </span>
            </div>
          </div>
        </Phone>
      );

    case "web_page":
      return (
        <Frame label={typeLabels.web_page}>
          <div style={{ padding: "8px 14px", background: "var(--surface-2)", borderBottom: "1px solid var(--border)" }}>
            <div className="mono xsmall" style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 999, padding: "5px 14px", wordBreak: "break-all", direction: "ltr", textAlign: "left" }}>
              🔒 {artifact.url}
            </div>
          </div>
          <div style={{ padding: 24 }} className="stack">
            <h2 style={{ fontSize: "1.2rem", fontWeight: 700 }}>{artifact.title}</h2>
            {artifact.description.map((p, i) => (
              <p key={i} className="secondary" style={{ lineHeight: 1.6 }}>
                {p}
              </p>
            ))}
            {artifact.fieldLabels.map((label) => (
              <div key={label} className="stack tight" aria-hidden>
                <span className="small secondary" style={{ fontWeight: 600 }}>{label}</span>
                <div style={{ height: 38, border: "1px solid var(--border-strong)", borderRadius: 8, background: "var(--surface-2)" }} />
              </div>
            ))}
            {artifact.fieldLabels.length > 0 && (
              <p className="xsmall muted">
                {t("محیط شبیه‌سازی: فیلدها تصویری هستند و هیچ داده‌ای تایایپ یا ارسال نمی‌شود.", "Simulation mode: Fields are visual indicators; no actual input is sent.")}
              </p>
            )}
          </div>
        </Frame>
      );

    case "narrative":
      return (
        <Frame label={typeLabels.narrative}>
          <div style={{ padding: 22 }} className="stack">
            <h2 style={{ fontSize: "1.2rem", fontWeight: 700 }}>{artifact.title}</h2>
            {artifact.text.map((p, i) => (
              <p key={i} style={{ lineHeight: 1.7, fontSize: "0.95rem" }}>{p}</p>
            ))}
          </div>
        </Frame>
      );

    case "file_share":
      return (
        <Frame label={typeLabels.file_share}>
          <div style={{ padding: 20 }} className="stack">
            <Attachment filename={artifact.resource} meta={`${t("مالک سند: ", "Owner: ")}${artifact.owner}`} />
            <dl className="kv">
              <dt>{t("به اشتراک گذاشته شده با", "Shared with")}</dt>
              <dd>{artifact.sharedWith.join(isFa ? "، " : ", ")}</dd>
              <dt>{t("سطح طبقه‌بندی محرمانگی", "Classification")}</dt>
              <dd>
                <span className="badge warning">{artifact.sensitivity}</span>
              </dd>
            </dl>
            {artifact.details.map((p, i) => (
              <p key={i} style={{ lineHeight: 1.6 }}>{p}</p>
            ))}
          </div>
        </Frame>
      );
  }
}

function Frame({ label = "", children }: { label?: string; children: ReactNode }) {
  return (
    <div className="card flush glass-card" style={{ maxWidth: 760 }}>
      {label && (
        <div className="xsmall muted" style={{ padding: "8px 16px", background: "var(--surface-2)", borderBottom: "1px solid var(--border)", fontWeight: 700, letterSpacing: "0.02em" }}>
          {label}
        </div>
      )}
      {children}
    </div>
  );
}

function Phone({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div style={{ maxWidth: 360, border: "10px solid var(--ink)", borderRadius: 36, overflow: "hidden", background: "var(--surface-2)", boxShadow: "0 12px 30px rgba(0,0,0,0.15)" }}>
      <div style={{ padding: "12px 16px", textAlign: "center", borderBottom: "1px solid var(--border)", background: "var(--surface)" }}>
        <strong className="small" style={{ fontWeight: 700 }}>{title}</strong>
      </div>
      <div className="stack" style={{ padding: 16, minHeight: 240 }}>
        {children}
      </div>
    </div>
  );
}

function Bubble({ side, meta, children }: { side: "left" | "right"; meta: string; children: ReactNode }) {
  const style: CSSProperties = {
    alignSelf: side === "left" ? "flex-start" : "flex-end",
    maxWidth: "85%",
    background: side === "left" ? "var(--surface)" : "var(--accent-soft)",
    border: "1px solid var(--border)",
    borderRadius: 14,
    padding: "10px 14px",
    boxShadow: "0 2px 6px rgba(0,0,0,0.03)",
  };
  return (
    <div style={style}>
      <p style={{ wordBreak: "break-word", lineHeight: 1.6 }}>{children}</p>
      <div className="xsmall muted" style={{ marginTop: 4, fontWeight: 500 }}>
        {meta}
      </div>
    </div>
  );
}

function InertLink({ text }: { text: string }) {
  const { t } = useLanguage();
  return (
    <span
      title={t("پیوندها در محیط شبیه‌سازی غیرفعال هستند. برای بررسی آدرس مقصد، از بخش بررسی‌های امنیتی کنار صفحه استفاده کنید.", "Links are inert in simulation. Use the inspect panel to inspect destinations.")}
      style={{ color: "var(--accent)", textDecoration: "underline", textDecorationStyle: "dotted", wordBreak: "break-all", cursor: "not-allowed", alignSelf: "flex-start", fontWeight: 600 }}
    >
      🔗 {text}
    </span>
  );
}

function Attachment({ filename, meta }: { filename: string; meta: string }) {
  return (
    <div className="row" style={{ border: "1px solid var(--border)", borderRadius: 10, padding: "10px 14px", background: "var(--surface-2)", flexWrap: "nowrap", alignSelf: "flex-start", gap: 10 }}>
      <span aria-hidden style={{ fontSize: "1.2rem" }}>📎</span>
      <div>
        <div className="small" style={{ fontWeight: 700, wordBreak: "break-all" }}>
          {filename}
        </div>
        <div className="xsmall muted">{meta}</div>
      </div>
    </div>
  );
}

function Avatar({ name, size = 38 }: { name: string; size?: number }) {
  const initials = name
    .replace(/[^A-Za-z0-9\u0600-\u06FF ]/g, "")
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0])
    .join("")
    .toUpperCase();
  return (
    <span
      aria-hidden
      style={{
        width: size,
        height: size,
        flex: "none",
        borderRadius: "50%",
        background: "var(--accent-soft)",
        color: "var(--accent)",
        display: "inline-grid",
        placeItems: "center",
        fontWeight: 700,
        fontSize: size / 2.6,
      }}
    >
      {initials || "👤"}
    </span>
  );
}

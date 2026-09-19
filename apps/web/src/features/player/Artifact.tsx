import type { PublicArtifact } from "@awareness/domain";
import type { CSSProperties, ReactNode } from "react";

/**
 * Realistic but inert renderings of scenario artifacts. Safety by construction:
 * - links are plain text (never <a>), so nothing navigates;
 * - no input elements exist, so nothing can be typed or captured;
 * - all content is rendered as React text (escaped), never as HTML.
 */
export function Artifact({ artifact }: { artifact: PublicArtifact }) {
  switch (artifact.type) {
    case "email":
      return (
        <Frame label="Email">
          <div style={{ padding: "16px 20px", borderBottom: "1px solid var(--border)" }} className="stack tight">
            {artifact.banner && (
              <div className="xsmall" style={{ background: "var(--warning-soft)", color: "var(--warning-ink)", padding: "4px 10px", borderRadius: 4, alignSelf: "flex-start" }}>
                ⚠ {artifact.banner}
              </div>
            )}
            <h2 style={{ fontSize: "1.15rem" }}>{artifact.subject}</h2>
            <div className="row between" style={{ alignItems: "flex-start" }}>
              <div className="row" style={{ flexWrap: "nowrap" }}>
                <Avatar name={artifact.from.name} />
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 600 }}>{artifact.from.name}</div>
                  <div className="xsmall muted" style={{ wordBreak: "break-all" }}>
                    &lt;{artifact.from.address}&gt;
                  </div>
                  <div className="xsmall muted">To: {artifact.to}</div>
                </div>
              </div>
              <span className="xsmall muted">{artifact.receivedAt}</span>
            </div>
          </div>
          <div style={{ padding: "16px 20px" }} className="stack">
            {artifact.body.map((p, i) => (
              <p key={i} style={{ whiteSpace: "pre-wrap" }}>
                {p}
              </p>
            ))}
            {artifact.links.map((l) => (
              <InertLink key={l.id} text={l.text} />
            ))}
            {artifact.attachments.length > 0 && (
              <div className="row" style={{ marginTop: 6 }}>
                {artifact.attachments.map((a) => (
                  <Attachment key={a.id} filename={a.filename} meta={`${a.fileType} · ${a.sizeKb} KB`} />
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
        <Frame label="Phone call">
          <div style={{ padding: 20, textAlign: "center", borderBottom: "1px solid var(--border)" }} className="stack tight">
            <div style={{ margin: "0 auto" }}>
              <Avatar name={artifact.caller.name} size={52} />
            </div>
            <strong>{artifact.caller.name}</strong>
            <span className="small muted">{artifact.caller.claimedRole}</span>
            <span className="xsmall muted">{artifact.caller.number}</span>
          </div>
          <div style={{ padding: 16 }} className="stack tight">
            {artifact.transcript.map((line, i) => (
              <Bubble key={i} side={line.speaker === "you" ? "right" : "left"} meta={line.speaker === "you" ? "You" : artifact.caller.name}>
                {line.text}
              </Bubble>
            ))}
          </div>
        </Frame>
      );

    case "chat":
      return (
        <Frame label={`${artifact.platform}${artifact.channel ? ` · ${artifact.channel}` : ""}`}>
          <div style={{ padding: 16 }} className="stack">
            {artifact.messages.map((m, i) => (
              <div key={i} className="row" style={{ alignItems: "flex-start", flexWrap: "nowrap" }}>
                <Avatar name={m.author} />
                <div className="stack tight" style={{ gap: 2 }}>
                  <div className="small">
                    <strong>{m.author}</strong> <span className="xsmall muted">{m.at}</span>
                  </div>
                  <p>{m.text}</p>
                </div>
              </div>
            ))}
            {artifact.links.map((l) => (
              <InertLink key={l.id} text={l.text} />
            ))}
            {artifact.attachments.map((a) => (
              <Attachment key={a.id} filename={a.filename} meta={`${a.fileType} · ${a.sizeKb} KB`} />
            ))}
          </div>
        </Frame>
      );

    case "mfa_prompt":
      return (
        <Phone title={artifact.app}>
          <div className="stack" style={{ background: "var(--surface)", borderRadius: 14, padding: 16, border: "1px solid var(--border)", gap: 10 }}>
            <div className="row between xsmall muted">
              <span>{artifact.app}</span>
              <span>{artifact.at}</span>
            </div>
            <strong>{artifact.note ?? "Approve sign-in request?"}</strong>
            <dl className="kv">
              <dt>Location</dt>
              <dd>{artifact.location}</dd>
              <dt>Device</dt>
              <dd>{artifact.device}</dd>
            </dl>
            {artifact.requestCount > 1 && <span className="badge warning">{artifact.requestCount} requests received</span>}
            <div className="row" aria-hidden style={{ opacity: 0.6 }}>
              <span className="btn small" style={{ flex: 1, pointerEvents: "none" }}>
                Deny
              </span>
              <span className="btn small primary" style={{ flex: 1, pointerEvents: "none" }}>
                Approve
              </span>
            </div>
          </div>
        </Phone>
      );

    case "web_page":
      return (
        <Frame label="Web browser">
          <div style={{ padding: "8px 12px", background: "var(--surface-2)", borderBottom: "1px solid var(--border)" }}>
            <div className="mono xsmall" style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 999, padding: "4px 12px", wordBreak: "break-all" }}>
              🔒 {artifact.url}
            </div>
          </div>
          <div style={{ padding: 24 }} className="stack">
            <h2>{artifact.title}</h2>
            {artifact.description.map((p, i) => (
              <p key={i} className="secondary">
                {p}
              </p>
            ))}
            {artifact.fieldLabels.map((label) => (
              <div key={label} className="stack tight" aria-hidden>
                <span className="small secondary">{label}</span>
                <div style={{ height: 36, border: "1px solid var(--border-strong)", borderRadius: 6, background: "var(--surface-2)" }} />
              </div>
            ))}
            {artifact.fieldLabels.length > 0 && <p className="xsmall muted">Simulation: fields are pictures only — nothing can be typed or sent.</p>}
          </div>
        </Frame>
      );

    case "narrative":
      return (
        <Frame label="Situation">
          <div style={{ padding: 20 }} className="stack">
            <h2>{artifact.title}</h2>
            {artifact.text.map((p, i) => (
              <p key={i}>{p}</p>
            ))}
          </div>
        </Frame>
      );

    case "file_share":
      return (
        <Frame label="File sharing">
          <div style={{ padding: 20 }} className="stack">
            <Attachment filename={artifact.resource} meta={`Owner: ${artifact.owner}`} />
            <dl className="kv">
              <dt>Shared with</dt>
              <dd>{artifact.sharedWith.join(", ")}</dd>
              <dt>Sensitivity</dt>
              <dd>
                <span className="badge warning">{artifact.sensitivity}</span>
              </dd>
            </dl>
            {artifact.details.map((p, i) => (
              <p key={i}>{p}</p>
            ))}
          </div>
        </Frame>
      );
  }
}

function Frame({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="card flush" style={{ maxWidth: 760 }}>
      <div className="xsmall muted" style={{ padding: "6px 14px", background: "var(--surface-2)", borderBottom: "1px solid var(--border)", letterSpacing: "0.04em" }}>
        {label}
      </div>
      {children}
    </div>
  );
}

function Phone({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div style={{ maxWidth: 360, border: "8px solid var(--ink)", borderRadius: 32, overflow: "hidden", background: "var(--surface-2)" }}>
      <div style={{ padding: "12px 16px", textAlign: "center", borderBottom: "1px solid var(--border)", background: "var(--surface)" }}>
        <strong className="small">{title}</strong>
      </div>
      <div className="stack" style={{ padding: 14, minHeight: 240 }}>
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
    padding: "8px 12px",
  };
  return (
    <div style={style}>
      <p style={{ wordBreak: "break-word" }}>{children}</p>
      <div className="xsmall muted" style={{ marginTop: 2 }}>
        {meta}
      </div>
    </div>
  );
}

function InertLink({ text }: { text: string }) {
  return (
    <span
      title="Links are disabled in simulations. Use the checks beside the message to see where a link goes."
      style={{ color: "var(--accent)", textDecoration: "underline", textDecorationStyle: "dotted", wordBreak: "break-all", cursor: "not-allowed", alignSelf: "flex-start" }}
    >
      {text}
    </span>
  );
}

function Attachment({ filename, meta }: { filename: string; meta: string }) {
  return (
    <div className="row" style={{ border: "1px solid var(--border)", borderRadius: 8, padding: "8px 12px", background: "var(--surface-2)", flexWrap: "nowrap", alignSelf: "flex-start" }}>
      <span aria-hidden>📎</span>
      <div>
        <div className="small" style={{ fontWeight: 500, wordBreak: "break-all" }}>
          {filename}
        </div>
        <div className="xsmall muted">{meta}</div>
      </div>
    </div>
  );
}

function Avatar({ name, size = 36 }: { name: string; size?: number }) {
  const initials = name
    .replace(/[^A-Za-z ]/g, "")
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
        background: "var(--surface-sunken)",
        color: "var(--ink-2)",
        display: "inline-grid",
        placeItems: "center",
        fontWeight: 600,
        fontSize: size / 2.8,
      }}
    >
      {initials || "?"}
    </span>
  );
}

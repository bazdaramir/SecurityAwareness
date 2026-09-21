import { useState, type FormEvent } from "react";
import { useAuth } from "../api/auth";
import { ErrorNotice } from "../components/ui";
import { useLanguage } from "../lib/i18n";

const DEMO_ACCOUNTS_FA = [
  ["learner@demo.local", "کاربر جدید (بدون سابقه قبلی)"],
  ["alex@demo.local", "کاربر دارای سابقه تمرین"],
  ["manager@demo.local", "مدیر واحد (مالی، عملیات)"],
  ["admin@demo.local", "راهبر ارشد سامانه"],
  ["ciso@demo.local", "مدیریت ارشد امنیت (CISO)"],
  ["exec@demo.local", "مدیر اجرایی / هیئت‌مدیره"],
  ["author@demo.local", "طراح سناریوهای آموزشی"],
  ["reviewer@demo.local", "ناظر و تاییدکننده سناریو"],
  ["auditor@demo.local", "ممیز و ناظر امنیتی"],
] as const;

const DEMO_ACCOUNTS_EN = [
  ["learner@demo.local", "New learner (no history)"],
  ["alex@demo.local", "Learner with history"],
  ["manager@demo.local", "Manager (Finance, Operations)"],
  ["admin@demo.local", "Program administrator"],
  ["ciso@demo.local", "Security leadership"],
  ["exec@demo.local", "Executive"],
  ["author@demo.local", "Scenario author"],
  ["reviewer@demo.local", "Scenario reviewer"],
  ["auditor@demo.local", "Auditor"],
] as const;

export function LoginPage() {
  const { login } = useAuth();
  const { isFa, toggleLang, t } = useLanguage();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  const demoAccounts = isFa ? DEMO_ACCOUNTS_FA : DEMO_ACCOUNTS_EN;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await login(email, password);
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ minHeight: "100%", display: "grid", placeItems: "center", padding: 16, direction: isFa ? "rtl" : "ltr", textAlign: isFa ? "right" : "left" }}>
      <div className="stack" style={{ width: "100%", maxWidth: 440, gap: 18 }}>
        <div className="row between" style={{ alignItems: "center" }}>
          <div className="brand" style={{ padding: 0 }}>
            <div
              style={{
                width: 38,
                height: 38,
                borderRadius: 10,
                background: "linear-gradient(135deg, #0d9488 0%, #0284c7 100%)",
                display: "grid",
                placeItems: "center",
                color: "#fff",
                fontWeight: 800,
                fontSize: "1.1rem",
                boxShadow: "0 4px 12px rgba(13, 148, 136, 0.3)",
              }}
            >
              🛡️
            </div>
            <div>
              <strong style={{ fontSize: "1.05rem", letterSpacing: isFa ? "normal" : "-0.01em" }}>
                {t("سامانه آگاهی‌بخشی امنیتی", "Security Practice")}
              </strong>
              <span style={{ fontSize: "0.78rem" }}>{t("سازمان / هالوورسن", "Halvorsen Freight")}</span>
            </div>
          </div>

          <button
            onClick={toggleLang}
            className="btn ghost small"
            style={{
              gap: 6,
              borderRadius: 20,
              padding: "4px 12px",
              background: "var(--surface-2)",
              border: "1px solid var(--border)",
              fontWeight: 600,
              fontSize: "0.8rem",
            }}
            title={t("تغییر زبان به انگلیسی", "Switch to Persian")}
          >
            🌐 {isFa ? "English (EN)" : "فارسی (FA)"}
          </button>
        </div>

        <form className="card stack glass-card" onSubmit={submit} style={{ padding: 24, gap: 14 }}>
          <h1 style={{ fontSize: "1.25rem", margin: 0, fontWeight: 700 }}>
            {t("ورود به سامانه", "Sign in")}
          </h1>
          {error ? <ErrorNotice error={error} /> : null}
          <label className="field">
            {t("پست الکترونیک کاری", "Work email")}
            <input className="input" type="email" autoComplete="username" required style={{ direction: "ltr" }} value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
          <label className="field">
            {t("گذرواژه", "Password")}
            <input className="input" type="password" autoComplete="current-password" required style={{ direction: "ltr" }} value={password} onChange={(e) => setPassword(e.target.value)} />
          </label>
          <button className="btn primary" type="submit" disabled={busy} style={{ fontWeight: 700, marginTop: 6 }}>
            {busy ? t("در حال ورود...", "Signing in…") : t("ورود به حساب کاربری", "Sign in")}
          </button>
        </form>

        {import.meta.env.DEV && (
          <details className="card disclosure glass-card">
            <summary style={{ fontWeight: 600, cursor: "pointer" }}>
              {t("حساب‌های آزمایشی و نقش‌های مختلف (محیط توسعه)", "Demo accounts (development only)")}
            </summary>
            <p className="small secondary" style={{ margin: "10px 0" }}>
              {t(
                "رمز عبور تمامی حساب‌ها برابر با DEMO_PASSWORD در فایل env. است. با کلیک بر روی هر نقش، ایمیل آن در فرم قرار می‌گیرد.",
                "All demo accounts use the DEMO_PASSWORD from your .env file. Choosing an account fills in the email."
              )}
            </p>
            <div className="stack tight">
              {demoAccounts.map(([address, label]) => (
                <button key={address} type="button" className="btn ghost small" style={{ justifyContent: "space-between", padding: "6px 10px" }} onClick={() => setEmail(address)}>
                  <span style={{ fontWeight: 500 }}>{label}</span>
                  <code style={{ fontSize: "0.78rem" }}>{address}</code>
                </button>
              ))}
            </div>
          </details>
        )}

        <p className="xsmall muted" style={{ lineHeight: 1.5, textAlign: "center" }}>
          {t(
            "این سامانه تصمیمات شما در سناریوها را صرفاً به منظور شخصی‌سازی فرآیند یادگیری ثبت می‌کند. این داده‌ها جهت توانمندسازی و ارتقای امنیت بوده و جنبه سرزنش یا رتبه‌بندی فردی ندارد.",
            "This platform records simulation decisions to tailor your learning. Results are used to build resilience — never to single anyone out."
          )}
        </p>
      </div>
    </div>
  );
}

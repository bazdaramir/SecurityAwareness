import { useState, type FormEvent } from "react";
import { useAuth } from "../api/auth";
import { ErrorNotice } from "../components/ui";

const DEMO_ACCOUNTS = [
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
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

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
    <div style={{ minHeight: "100%", display: "grid", placeItems: "center", padding: 16 }}>
      <div className="stack" style={{ width: "100%", maxWidth: 420, gap: 18 }}>
        <div className="brand" style={{ padding: 0 }}>
          <img src="/favicon.svg" width={40} height={40} alt="" />
          <div>
            <strong style={{ fontSize: "1.15rem" }}>Security Practice</strong>
            <span>Halvorsen Freight</span>
          </div>
        </div>
        <form className="card stack" onSubmit={submit}>
          <h1 style={{ fontSize: "1.3rem" }}>Sign in</h1>
          {error ? <ErrorNotice error={error} /> : null}
          <label className="field">
            Work email
            <input className="input" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
          <label className="field">
            Password
            <input className="input" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
          </label>
          <button className="btn primary" type="submit" disabled={busy}>
            {busy ? "Signing in…" : "Sign in"}
          </button>
        </form>
        {import.meta.env.DEV && (
          <details className="card disclosure">
            <summary>Demo accounts (development only)</summary>
            <p className="small secondary" style={{ margin: "10px 0" }}>
              All demo accounts use the <code>DEMO_PASSWORD</code> from your <code>.env</code> file. Choosing an account fills in the email only.
            </p>
            <div className="stack tight">
              {DEMO_ACCOUNTS.map(([address, label]) => (
                <button key={address} type="button" className="btn ghost small" style={{ justifyContent: "space-between" }} onClick={() => setEmail(address)}>
                  <span>{label}</span>
                  <code>{address}</code>
                </button>
              ))}
            </div>
          </details>
        )}
        <p className="xsmall muted">
          This platform records the decisions you make in practice scenarios to tailor your learning. Results are used to support learning — never to
          single anyone out.
        </p>
      </div>
    </div>
  );
}

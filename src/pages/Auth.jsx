import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Icon } from "@/components/Icon";
import { DIFFICULTY_OPTIONS } from "@/components/DifficultyPicker";
import { useApp } from "@/context/AppContext";
import { logIn, requestPasswordReset, setNewPassword, signUp } from "@/api";

function AuthShell({ title, subtitle, children, footer }) {
  return (
    <main className="auth-page">
      <div className="auth-card">
        <div className="brand auth-brand">
          <span className="brand-mark">
            <Icon name="bolt" size={20} filled />
          </span>
          <span>
            Quizbolt<span className="brand-dot">.</span>
          </span>
        </div>
        <h1>{title}</h1>
        <p className="subtitle">{subtitle}</p>
        {children}
        {footer && <p className="auth-footer">{footer}</p>}
      </div>
    </main>
  );
}

function Field({ id, label, type = "text", value, onChange, error, autoComplete, hint, autoFocus }) {
  const [show, setShow] = useState(false);
  const isPassword = type === "password";
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className="field-row">
        <input
          id={id}
          type={isPassword && show ? "text" : type}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          autoComplete={autoComplete}
          autoFocus={autoFocus}
          aria-invalid={Boolean(error)}
          aria-describedby={`${id}-hint`}
        />
        {isPassword && (
          <button type="button" className="secondary-btn small" onClick={() => setShow((v) => !v)} aria-pressed={show}>
            {show ? "Hide" : "Show"}
          </button>
        )}
      </div>
      <p id={`${id}-hint`} className={`field-hint${error ? " error" : ""}`} role={error ? "alert" : undefined}>
        {error || hint || "\u00a0"}
      </p>
    </div>
  );
}

// runs an API call, keeping the form disabled while it is in flight
function useSubmit() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function run(fn) {
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (err) {
      setError(err.message || "Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, run };
}

export function Login() {
  const { signIn } = useApp();
  const navigate = useNavigate();
  const location = useLocation();
  const from = location.state?.from ?? "/";
  const locked = Boolean(location.state?.locked);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const { busy, error, run } = useSubmit();

  function submit(e) {
    e.preventDefault();
    run(async () => {
      const { user } = await logIn({ email, password });
      signIn(user);
      navigate(from, { replace: true });
    });
  }

  return (
    <AuthShell
      title="Welcome back"
      subtitle={locked ? "Sign in or create an account to play and keep your progress." : "Sign in to pick up where you left off."}
      footer={
        <>
          New here? <Link to="/signup">Create an account</Link>
        </>
      }
    >
      <form onSubmit={submit} noValidate>
        <Field id="login-email" label="Email" type="email" value={email} onChange={setEmail} autoComplete="email" autoFocus />
        <Field id="login-password" label="Password" type="password" value={password} onChange={setPassword} autoComplete="current-password" error={error} />
        <p className="auth-forgot"><Link to="/forgot-password">Forgot password?</Link></p>
        <button className="primary-btn auth-submit" type="submit" disabled={busy || !email || !password}>
          {busy ? "Signing in…" : "Sign in"}
        </button>
      </form>
      <p className="auth-footer"><Link to="/">Browse without signing in</Link></p>
    </AuthShell>
  );
}

export function Signup() {
  const { signIn, setOnboarded } = useApp();
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const { busy, error, run } = useSubmit();
  const weak = password.length > 0 && password.length < 8;

  function submit(e) {
    e.preventDefault();
    if (weak) return;
    run(async () => {
      const { user } = await signUp({ name, email, password });
      signIn(user);
      setOnboarded(false);
      navigate("/welcome", { replace: true });
    });
  }

  return (
    <AuthShell
      title="Create your account"
      subtitle="Save your name and progress, and play with friends."
      footer={
        <>
          Already have an account? <Link to="/login">Sign in</Link>
        </>
      }
    >
      <form onSubmit={submit} noValidate>
        <Field id="su-name" label="Display name" value={name} onChange={setName} autoComplete="nickname" autoFocus />
        <Field id="su-email" label="Email" type="email" value={email} onChange={setEmail} autoComplete="email" />
        <Field
          id="su-password"
          label="Password"
          type="password"
          value={password}
          onChange={setPassword}
          autoComplete="new-password"
          hint="At least 8 characters."
          error={weak ? "Use at least 8 characters." : error}
        />
        <button className="primary-btn auth-submit" type="submit" disabled={busy || !name.trim() || !email || password.length < 8}>
          {busy ? "Creating account…" : "Create account"}
        </button>
      </form>
    </AuthShell>
  );
}

export function Forgot() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const { busy, error, run } = useSubmit();

  function submit(e) {
    e.preventDefault();
    run(async () => {
      await requestPasswordReset({ email });
      setSent(true);
    });
  }

  return (
    <AuthShell title="Reset your password" subtitle="Enter your email and we'll send you a reset link." footer={<Link to="/login">Back to sign in</Link>}>
      {sent ? (
        <p className="auth-sent" role="status">
          If an account exists for <strong>{email}</strong>, a reset link is on its way. 
        </p>
      ) : (
        <form onSubmit={submit} noValidate>
          <Field id="fp-email" label="Email" type="email" value={email} onChange={setEmail} autoComplete="email" error={error} autoFocus />
          <button className="primary-btn auth-submit" type="submit" disabled={busy || !email}>
            {busy ? "Sending…" : "Send reset link"}
          </button>
        </form>
      )}
    </AuthShell>
  );
}

// Where the reset email's link lands. Supabase puts a short-lived token in the address (#access_token=...&type=recovery).
export function ResetPassword() {
  // read the token once, then take it out of the address bar so it doesn't stay in the browser history
  const [token] = useState(() => {
    const params = new URLSearchParams(window.location.hash.slice(1));
    return params.get("type") === "recovery" ? params.get("access_token") : null;
  });
  useEffect(() => {
    if (window.location.hash) window.history.replaceState(null, "", window.location.pathname);
  }, []);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [done, setDone] = useState(false);
  const { busy, error, run } = useSubmit();
  const weak = password.length > 0 && password.length < 8;
  const mismatch = confirm.length > 0 && confirm !== password;

  function submit(e) {
    e.preventDefault();
    run(async () => {
      try {
        await setNewPassword({ token, password });
      } catch (err) {
        if (err.code === "invalid_token") throw new Error("This reset link has expired. Please request a new one.", { cause: err });
        throw err;
      }
      setDone(true);
    });
  }

  if (!token) {
    return (
      <AuthShell title="Link not valid" subtitle="This reset link is missing, already used, or has expired." footer={<Link to="/login">Back to sign in</Link>}>
        <Link className="primary-btn auth-submit" to="/forgot-password">
          Request a new link
        </Link>
      </AuthShell>
    );
  }

  return (
    <AuthShell title="Choose a new password" subtitle="Use at least 8 characters." footer={<Link to="/login">Back to sign in</Link>}>
      {done ? (
        <>
          <p className="auth-sent" role="status">
            Your password is updated. You can sign in with it now.
          </p>
          <Link className="primary-btn auth-submit" to="/login">
            Go to sign in
          </Link>
        </>
      ) : (
        <form onSubmit={submit} noValidate>
          <Field id="rp-password" label="New password" type="password" value={password} onChange={setPassword} autoComplete="new-password" error={weak ? "Use at least 8 characters." : error} autoFocus />
          <Field id="rp-confirm" label="Confirm password" type="password" value={confirm} onChange={setConfirm} autoComplete="new-password" error={mismatch ? "The passwords don't match." : ""} />
          <button className="primary-btn auth-submit" type="submit" disabled={busy || password.length < 8 || password !== confirm}>
            {busy ? "Saving…" : "Save new password"}
          </button>
        </form>
      )}
    </AuthShell>
  );
}

// onboarding after sign-up: three quick choices, all of them changeable later in Settings
export function Welcome() {
  const { name, setName, prefs, setPref, setOnboarded } = useApp();
  const navigate = useNavigate();
  const [draft, setDraft] = useState(name);
  const clean = draft.trim().replace(/\s+/g, " ");

  function finish() {
    if (clean && clean.length <= 24) setName(clean);
    setOnboarded(true);
    navigate("/", { replace: true });
  }

  return (
    <AuthShell title="Let's set you up" subtitle="Three quick choices. You can change them any time in Settings.">
      <Field id="wl-name" label="What should we call you?" value={draft} onChange={setDraft} error={clean.length > 24 ? "Keep it to 24 characters or fewer." : ""} autoFocus />
      <div className="field">
        <label>Difficulty</label>
        <div className="seg" role="group" aria-label="Difficulty">
          {DIFFICULTY_OPTIONS.map((o) => (
            <button key={o.id} type="button" className={prefs.difficulty === o.id ? "active" : ""} aria-pressed={prefs.difficulty === o.id} onClick={() => setPref("difficulty", o.id)}>
              {o.label}
            </button>
          ))}
        </div>
      </div>
      <div className="field">
        <label>Time per question</label>
        <div className="seg" role="group" aria-label="Time per question">
          {[15, 20, 30].map((t) => (
            <button key={t} type="button" className={prefs.questionTime === t ? "active" : ""} aria-pressed={prefs.questionTime === t} onClick={() => setPref("questionTime", t)}>
              {t}s
            </button>
          ))}
        </div>
      </div>
      <button className="primary-btn auth-submit" onClick={finish} disabled={!clean || clean.length > 24}>
        Start playing <Icon name="arrow" size={18} />
      </button>
    </AuthShell>
  );
}

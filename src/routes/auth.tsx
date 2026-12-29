import { tr } from "@/nexus/lib/i18n";
import { setLang, usePrefs } from "@/nexus/lib/prefs";
import { StudioMark } from "@/nexus/lib/StudioMark";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type FormEvent } from "react";
import { ChevronDown, Shield } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { forgetAccount, listAccounts, type SavedAccount } from "@/nexus/lib/accounts";
import { arError, isValidUsername } from "@/nexus/lib/rules";

export const Route = createFileRoute("/auth")({
  head: () => ({
    meta: [
      { title: "تسجيل الدخول — NEXUS" },
      { name: "description", content: "سجّل دخولك أو أنشئ حسابك في NEXUS وابدأ التواصل مع مجتمعك." },
      { property: "og:title", content: "تسجيل الدخول — NEXUS" },
      { property: "og:description", content: "سجّل دخولك أو أنشئ حسابك في NEXUS وابدأ التواصل مع مجتمعك." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: AuthPage,
});

type Mode = "login" | "signup" | "forgot";

function AuthPage() {
  const { lang } = usePrefs();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [mode, setMode] = useState<Mode>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [username, setUsername] = useState("");
  const [available, setAvailable] = useState<boolean | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [canResend, setCanResend] = useState(false);
  const [busy, setBusy] = useState(false);
  const [accounts, setAccounts] = useState<SavedAccount[]>([]);
  const [currentId, setCurrentId] = useState<string | null>(null);

  useEffect(() => {
    setAccounts(listAccounts());
    void supabase.auth.getSession().then(({ data }) => setCurrentId(data.session?.user.id ?? null));
  }, []);

  useEffect(() => {
    setAvailable(null);
    if (mode !== "signup" || !isValidUsername(username)) return;
    const t = setTimeout(async () => {
      const { data } = await supabase.rpc("username_available", { _username: username });
      setAvailable(data ?? null);
    }, 350);
    return () => clearTimeout(t);
  }, [username, mode]);

  const reset = (next: Mode) => {
    setMode(next);
    setError("");
    setNotice("");
    setCanResend(false);
  };

  async function enterApp() {
    queryClient.clear();
    await navigate({ to: "/app", replace: true });
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setNotice("");
    setCanResend(false);
    setBusy(true);
    try {
      if (mode === "forgot") {
        const { error: err } = await supabase.auth.resetPasswordForEmail(email, {
          redirectTo: `${window.location.origin}/reset-password`,
        });
        if (err) throw err;
        setNotice(tr("أرسلنا رابط إعادة تعيين كلمة المرور إلى بريدك الإلكتروني."));
      } else if (mode === "signup") {
        if (!isValidUsername(username)) {
          setError(tr("اسم المستخدم: 3 إلى 24 حرفًا إنجليزيًا صغيرًا أو رقمًا أو _."));
          return;
        }
        const { data: free } = await supabase.rpc("username_available", { _username: username });
        if (free === false) {
          setError(tr("اسم المستخدم محجوز. اختر اسمًا آخر."));
          return;
        }
        const { data, error: err } = await supabase.auth.signUp({
          email,
          password,
          options: {
            emailRedirectTo: `${window.location.origin}/app`,
            data: { display_name: displayName.trim() || username, username },
          },
        });
        if (err) throw err;
        if (data.session) await enterApp();
        else if (data.user && data.user.identities && data.user.identities.length === 0)
          setError(tr("هذا البريد مسجّل مسبقًا. سجّل الدخول بدلًا من ذلك."));
        else {
          setNotice(tr("أرسلنا رابط التحقق إلى بريدك الإلكتروني. افتح الرسالة لتفعيل الحساب ثم سجّل الدخول."));
          setCanResend(true);
        }
      } else {
        const { error: err } = await supabase.auth.signInWithPassword({ email, password });
        if (err) {
          if (err.message.toLowerCase().includes("not confirmed")) setCanResend(true);
          throw err;
        }
        await enterApp();
      }
    } catch (err) {
      setError(arError(err));
    } finally {
      setBusy(false);
    }
  }

  async function resend() {
    const { error: err } = await supabase.auth.resend({
      type: "signup",
      email,
      options: { emailRedirectTo: `${window.location.origin}/app` },
    });
    if (err) setError(arError(err));
    else setNotice(tr("أعدنا إرسال رسالة التحقق. تفقّد بريدك."));
  }

  async function switchTo(account: SavedAccount) {
    setError("");
    const { error: err } = await supabase.auth.setSession({
      access_token: account.access_token,
      refresh_token: account.refresh_token,
    });
    if (err) {
      forgetAccount(account.id);
      setAccounts(listAccounts());
      setEmail(account.email);
      setError(tr("انتهت جلسة هذا الحساب. سجّل الدخول من جديد."));
      return;
    }
    await enterApp();
  }

  const others = accounts.filter((a) => a.id !== currentId);

  return (
    <div className="app">
      <div className="ambient a1" />
      <div className="ambient a2" />
      <div className="auth-wrap">
        <div className="auth-card glass">
          <div className="brand big">
            <div className="brand-mark">N</div>
            <span>NEXUS</span>
          </div>
          <p className="eyebrow">YOUR SPACE. YOUR PEOPLE.</p>
          <h1>{mode === "login" ? tr("مرحباً بعودتك") : mode === "signup" ? tr("أنشئ مساحتك") : tr("استعادة كلمة المرور")}</h1>
          <p className="muted">
            {mode === "forgot" ? tr("اكتب بريدك وسنرسل لك رابط الاستعادة") : tr("ادخل إلى مجتمعك وابدأ التواصل")}
          </p>
          <form onSubmit={submit} className="auth-form">
            {mode === "signup" && (
              <>
                <label>
                  {tr("اسم العرض")}
                  <input
                    className="rtl"
                    value={displayName}
                    maxLength={40}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder={tr("اسمك داخل NEXUS")}
                  />
                </label>
                <label>
                  {tr("اسم المستخدم")}
                  <input
                    required
                    value={username}
                    maxLength={24}
                    onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ""))}
                    placeholder="username"
                    autoCapitalize="none"
                  />
                  {username.length > 0 && !isValidUsername(username) && (
                    <span className="hint bad-text">{tr("3 أحرف على الأقل: حروف إنجليزية صغيرة وأرقام و _")}</span>
                  )}
                  {available === true && <span className="hint ok-text">{tr("اسم المستخدم متاح")}</span>}
                  {available === false && <span className="hint bad-text">{tr("اسم المستخدم محجوز")}</span>}
                </label>
              </>
            )}
            <label>
              {tr("البريد الإلكتروني")}
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                autoComplete="email"
              />
            </label>
            {mode !== "forgot" && (
              <label>
                {tr("كلمة المرور")}
                <input
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={tr("6 أحرف على الأقل")}
                  autoComplete={mode === "signup" ? "new-password" : "current-password"}
                />
              </label>
            )}
            {error && <div className="error">{error}</div>}
            {notice && <div className="notice">{notice}</div>}
            {canResend && (
              <button type="button" className="link-btn" onClick={resend}>
                {tr("إعادة إرسال رسالة التحقق")}
              </button>
            )}
            <button className="primary full" disabled={busy}>
              {mode === "login" ? tr("تسجيل الدخول") : mode === "signup" ? tr("إنشاء الحساب") : tr("إرسال رابط الاستعادة")}{" "}
              <ChevronDown size={16} />
            </button>
          </form>
          {mode === "login" && (
            <button className="switch" onClick={() => reset("forgot")}>
              {tr("نسيت كلمة المرور؟")}
            </button>
          )}
          <div>
            <button className="switch" onClick={() => reset(mode === "login" ? "signup" : "login")}>
              {mode === "login" ? tr("ما عندك حساب؟ أنشئ حساب") : tr("عندك حساب؟ سجّل دخولك")}
            </button>
          </div>
          {others.length > 0 && (
            <div style={{ marginTop: 18, textAlign: "start" }}>
              <div className="nav-label">{tr("حسابات محفوظة على هذا الجهاز")}</div>
              {others.map((a) => (
                <button key={a.id} className="account-row" onClick={() => switchTo(a)}>
                  <div className="avatar">{(a.name[0] ?? "?").toUpperCase()}</div>
                  <div className="grow">
                    <b>{a.name}</b>
                    <small>{a.email}</small>
                  </div>
                  <span className="hint">{tr("تبديل")}</span>
                </button>
              ))}
            </div>
          )}
          {currentId && (
            <div style={{ marginTop: 12 }}>
              <Link to="/app" className="link-btn">
                {tr("العودة إلى حسابي الحالي")}
              </Link>
            </div>
          )}
          <div className="secure">
            <Shield size={14} /> {tr("تسجيل آمن بالبريد الإلكتروني مع التحقق")}
          </div>
          <div className="studio-row">
            <StudioMark />
          </div>
        </div>
      </div>
    </div>
  );
}

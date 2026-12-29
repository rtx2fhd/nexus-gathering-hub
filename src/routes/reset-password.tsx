import { tr } from "@/nexus/lib/i18n";
import { usePrefs } from "@/nexus/lib/prefs";
import { StudioMark } from "@/nexus/lib/StudioMark";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { supabase } from "@/integrations/supabase/client";
import { arError } from "@/nexus/lib/rules";

export const Route = createFileRoute("/reset-password")({
  head: () => ({
    meta: [
      { title: "كلمة مرور جديدة — NEXUS" },
      { name: "description", content: "عيّن كلمة مرور جديدة لحسابك في NEXUS." },
      { property: "og:title", content: "كلمة مرور جديدة — NEXUS" },
      { property: "og:description", content: "عيّن كلمة مرور جديدة لحسابك في NEXUS." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: ResetPasswordPage,
});

function ResetPasswordPage() {
  usePrefs();
  const navigate = useNavigate();
  const [password, setPassword] = useState("");
  const [ready, setReady] = useState<boolean | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    // The emailed link signs the user in with a recovery session; without one there is nothing to reset.
    const isRecovery = window.location.hash.includes("type=recovery");
    void supabase.auth.getSession().then(({ data }) => setReady(isRecovery || !!data.session));
  }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setBusy(true);
    const { error: err } = await supabase.auth.updateUser({ password });
    setBusy(false);
    if (err) setError(arError(err));
    else await navigate({ to: "/app", replace: true });
  }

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
          <h1>{tr("كلمة مرور جديدة")}</h1>
          {ready === false ? (
            <>
              <p className="muted">{tr("هذا الرابط غير صالح أو انتهت صلاحيته. اطلب رابطًا جديدًا من صفحة الدخول.")}</p>
              <Link to="/auth" className="link-btn">
                {tr("العودة لتسجيل الدخول")}
              </Link>
            </>
          ) : (
            <form onSubmit={submit} className="auth-form">
              <label>
                {tr("كلمة المرور الجديدة")}
                <input
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={tr("6 أحرف على الأقل")}
                  autoComplete="new-password"
                />
              </label>
              {error && <div className="error">{error}</div>}
              <button className="primary full" disabled={busy || ready === null}>
                {tr("حفظ كلمة المرور")}
              </button>
            </form>
          )}
          <div className="studio-row">
            <StudioMark />
          </div>
        </div>
      </div>
    </div>
  );
}

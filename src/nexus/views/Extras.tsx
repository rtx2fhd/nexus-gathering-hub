import { useEffect, useState } from "react";
import { Check, Copy, Send } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import type { FriendEntry, Server } from "../lib/data";
import { tr } from "../lib/i18n";
import { inviteLink } from "../lib/invites";
import { THEMES, clearGlassBackground, loadGlassBackground, setGlassBackground, setGlassBackgroundOpacity, setGlassBlur, setGlassOpacity, setLang, setTheme, usePrefs, type Theme } from "../lib/prefs";
import { arError } from "../lib/rules";
import { Avatar, Modal, useNotify } from "../lib/ui";

const themeName = (t: Theme) => (t === "nexus" ? tr("الحالي") : t === "dark" ? tr("داكن") : t === "white" ? tr("أبيض") : tr("زجاج سائل"));

/** Language and theme, from the side menu. */
export function SettingsModal({ onClose }: { onClose: () => void }) {
  const { lang, theme, glassOpacity, glassBlur, glassBackgroundOpacity } = usePrefs();
  const [customBackgroundName, setCustomBackgroundName] = useState<string | null>(null);
  const [backgroundError, setBackgroundError] = useState("");
  useEffect(() => {
    void loadGlassBackground().then((name) => setCustomBackgroundName(name));
  }, []);
  return (
    <Modal onClose={onClose} label={tr("اللغة والمظهر")}>
      <h2>{tr("اللغة والمظهر")}</h2>
      <div className="section-title">{tr("اللغة")}</div>
      <div className="chips" role="group" aria-label={tr("اللغة")}>
        <button type="button" className={"chip" + (lang === "ar" ? " on" : "")} aria-pressed={lang === "ar"} onClick={() => setLang("ar")}>
          العربية
        </button>
        <button type="button" className={"chip" + (lang === "en" ? " on" : "")} aria-pressed={lang === "en"} onClick={() => setLang("en")}>
          English
        </button>
      </div>
      <div className="section-title">{tr("المظهر")}</div>
      <div className="chips" role="group" aria-label={tr("المظهر")}>
        {THEMES.map((t) => (
          <button type="button" key={t} className={"chip" + (theme === t ? " on" : "")} aria-pressed={theme === t} onClick={() => setTheme(t)}>
            <i className={"swatch sw-" + t} /> {themeName(t)}
          </button>
        ))}
      </div>
      {theme === "glass" && (
        <div className="glass-controls">
          <label className="range-field">
            <span>{tr("درجة الشفافية")} <b>{glassOpacity}%</b></span>
            <input
              type="range"
              min="5"
              max="60"
              step="1"
              value={glassOpacity}
              onChange={(event) => setGlassOpacity(Number(event.target.value))}
              aria-label={tr("درجة الشفافية")}
            />
          </label>
          <label className="range-field">
            <span>{tr("درجة الضبابية")} <b>{glassBlur}px</b></span>
            <input
              type="range"
              min="0"
              max="40"
              step="1"
              value={glassBlur}
              onChange={(event) => setGlassBlur(Number(event.target.value))}
              aria-label={tr("درجة الضبابية")}
            />
          </label>
          <label className="range-field">
            <span>{tr("شفافية خلفية الزجاج")} <b>{glassBackgroundOpacity}%</b></span>
            <input
              type="range"
              min="5"
              max="100"
              step="1"
              value={glassBackgroundOpacity}
              onChange={(event) => setGlassBackgroundOpacity(Number(event.target.value))}
              aria-label={tr("شفافية خلفية الزجاج")}
            />
          </label>
          <div className="background-upload">
            <div>
              <span>{tr("خلفية الزجاج")}</span>
              <small>{customBackgroundName ?? tr("الخلفية الافتراضية")}</small>
            </div>
            <div className="background-upload-actions">
              <label className="outline-btn background-upload-label">
                {tr("اختيار صورة")}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/avif,image/gif,image/svg+xml,image/bmp,image/x-icon,.jpg,.jpeg,.png,.webp,.avif,.gif,.svg,.bmp,.ico"
                  onChange={async (event) => {
                    const file = event.target.files?.[0];
                    if (!file) return;
                    setBackgroundError("");
                    const result = await setGlassBackground(file);
                    if (!result.ok) {
                      setBackgroundError(
                        result.message === "size"
                          ? tr("الحد الأقصى للصورة 100 ميغابايت.")
                          : result.message === "type"
                            ? tr("صيغة الصورة غير مدعومة.")
                            : tr("تعذر حفظ الصورة على هذا الجهاز."),
                      );
                    } else {
                      setCustomBackgroundName(file.name);
                    }
                    event.target.value = "";
                  }}
                />
              </label>
              {customBackgroundName && (
                <button
                  type="button"
                  className="outline-btn"
                  onClick={async () => {
                    if (await clearGlassBackground()) {
                      setCustomBackgroundName(null);
                      setBackgroundError("");
                    } else setBackgroundError(tr("تعذر حذف الصورة."));
                  }}
                >
                  {tr("إزالة")}
                </button>
              )}
            </div>
            {backgroundError && <small className="bad-text">{backgroundError}</small>}
          </div>
        </div>
      )}
      <p className="hint">{tr("يُحفظ اختيارك على هذا الجهاز.")}</p>
    </Modal>
  );
}

/** Copy a server's invite link, or send it to friends as a direct message. */
export function InviteModal({ me, server, friends, onClose }: { me: string; server: Server; friends: FriendEntry[]; onClose: () => void }) {
  const notify = useNotify();
  const link = inviteLink(window.location.origin, server.invite_code);
  const [sent, setSent] = useState<string[]>([]);
  const [busy, setBusy] = useState<string | null>(null);

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      notify(tr("تم نسخ رابط الدعوة"));
    } catch {
      notify(tr("تعذر النسخ تلقائيًا. انسخ الرابط يدويًا."));
    }
  }
  async function send(f: FriendEntry) {
    if (busy) return;
    setBusy(f.profile.id);
    const content = tr("انضم إلى سيرفري «{name}» على NEXUS:", { name: server.name }) + "\n" + link;
    const { error } = await supabase.from("messages").insert({ sender_id: me, recipient_id: f.profile.id, content });
    setBusy(null);
    if (error) return notify(arError(error));
    setSent((s) => [...s, f.profile.id]);
    notify(tr("تم إرسال الدعوة إلى {name}", { name: f.profile.display_name }));
  }

  return (
    <Modal onClose={onClose} label={tr("دعوة إلى السيرفر")} wide>
      <h2>{tr("دعوة إلى السيرفر")}</h2>
      <label className="field">
        {tr("رابط الدعوة")}
        <div className="invite-box">
          <input className="ltr" style={{ flex: 1, minWidth: 140 }} readOnly value={link} data-testid="invite-link" onFocus={(e) => e.target.select()} />
          <button type="button" className="primary" onClick={() => void copy()}>
            <Copy size={14} /> {tr("نسخ الرابط")}
          </button>
        </div>
        <span className="hint">{tr("أي شخص يفتح هذا الرابط ينضم إلى «{name}».", { name: server.name })}</span>
      </label>
      <div className="section-title">{tr("أرسل دعوة لأصدقائك")}</div>
      <div className="friend-list">
        {friends.map((f) => {
          const done = sent.includes(f.profile.id);
          return (
            <div className="friend-row" key={f.friendshipId} data-testid="invite-friend">
              <Avatar profile={f.profile} />
              <div className="friend-info">
                <b>{f.profile.display_name}</b>
                <small>@{f.profile.username}</small>
              </div>
              <div className="row-actions">
                <button type="button" className="outline-btn" disabled={done || busy === f.profile.id} onClick={() => void send(f)}>
                  {done ? <Check size={14} /> : <Send size={14} />} {done ? tr("تم الإرسال") : tr("إرسال دعوة")}
                </button>
              </div>
            </div>
          );
        })}
      </div>
      {friends.length === 0 && <div className="hint">{tr("أضف أصدقاء أولًا لتدعوهم مباشرة.")}</div>}
    </Modal>
  );
}

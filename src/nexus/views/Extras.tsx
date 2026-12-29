import { useState } from "react";
import { Check, Copy, Send } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import type { FriendEntry, Server } from "../lib/data";
import { tr } from "../lib/i18n";
import { inviteLink } from "../lib/invites";
import { THEMES, setLang, setTheme, usePrefs, type Theme } from "../lib/prefs";
import { arError } from "../lib/rules";
import { Avatar, Modal, useNotify } from "../lib/ui";

const themeName = (t: Theme) => (t === "nexus" ? tr("الحالي") : t === "dark" ? tr("داكن") : t === "white" ? tr("أبيض") : tr("زجاج سائل"));

/** Language and theme, from the side menu. */
export function SettingsModal({ onClose }: { onClose: () => void }) {
  const { lang, theme } = usePrefs();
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

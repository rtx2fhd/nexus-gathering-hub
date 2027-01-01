import { useEffect, useState } from "react";
import { Check, Copy, Crown, Send, Shield, Upload, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import type { FriendEntry, Server } from "../lib/data";
import { tr } from "../lib/i18n";
import { inviteLink } from "../lib/invites";
import { THEMES, clearGlassBackground, loadGlassBackground, setGlassBackground, setGlassBackgroundOpacity, setGlassBlur, setGlassOpacity, setLang, setTheme, usePrefs, type Theme } from "../lib/prefs";
import { arError } from "../lib/rules";
import { Avatar, Modal, useNotify } from "../lib/ui";
import { grantPremium, readPremiumState, revokePremium } from "../lib/premium";

const themeName = (t: Theme) => (t === "nexus" ? tr("الحالي") : t === "dark" ? tr("داكن") : t === "white" ? tr("أبيض") : tr("زجاج سائل"));

type PremiumDemoTicket = { id: string; ownerId: string; owner: string; receiptName: string; status: "pending" | "approved" | "rejected"; createdAt: string; adminReply?: string };

const PREMIUM_DEMO_DB = "nexus-premium-demo";
const PREMIUM_RECEIPTS_STORE = "receipts";

function openPremiumDemoDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB unavailable"));
      return;
    }
    const request = indexedDB.open(PREMIUM_DEMO_DB, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(PREMIUM_RECEIPTS_STORE)) {
        request.result.createObjectStore(PREMIUM_RECEIPTS_STORE);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function savePremiumReceipt(id: string, file: File) {
  const db = await openPremiumDemoDb();
  return new Promise<void>((resolve, reject) => {
    const request = db.transaction(PREMIUM_RECEIPTS_STORE, "readwrite").objectStore(PREMIUM_RECEIPTS_STORE).put(file, id);
    request.onsuccess = () => {
      db.close();
      resolve();
    };
    request.onerror = () => {
      db.close();
      reject(request.error);
    };
  });
}

async function loadPremiumReceipt(id: string) {
  const db = await openPremiumDemoDb();
  return new Promise<Blob | null>((resolve, reject) => {
    const request = db.transaction(PREMIUM_RECEIPTS_STORE, "readonly").objectStore(PREMIUM_RECEIPTS_STORE).get(id);
    request.onsuccess = () => {
      db.close();
      resolve(request.result ?? null);
    };
    request.onerror = () => {
      db.close();
      reject(request.error);
    };
  });
}

/** Local-only walkthrough for the proposed premium subscription and admin ticket flow. */
export function PremiumPreviewModal({ onClose, username, userId }: { onClose: () => void; username?: string | undefined; userId: string }) {
  const notify = useNotify();
  const [receiptName, setReceiptName] = useState("");
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [tickets, setTickets] = useState<PremiumDemoTicket[]>([]);
  const [receiptUrls, setReceiptUrls] = useState<Record<string, string>>({});
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [premiumTarget, setPremiumTarget] = useState("");
  const [submittingTicket, setSubmittingTicket] = useState(false);
  const [premiumActive, setPremiumActive] = useState(false);
  const isAdmin = username?.trim().toLowerCase() === "qsr";
  const premiumKey = `nexus.premium-demo-active:${userId}`;

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem("nexus.premium-demo-tickets") ?? "[]") as PremiumDemoTicket[];
      setTickets(saved.map((ticket) => ticket.ownerId ? ticket : { ...ticket, ownerId: `legacy:${ticket.owner}` }));
      setPremiumActive(readPremiumState(userId) !== null);
    } catch {
      setTickets([]);
    }
  }, [premiumKey]);

  useEffect(() => {
    if (!isAdmin || tickets.length === 0) return;
    let active = true;
    const urls: string[] = [];
    void Promise.all(tickets.map(async (ticket) => {
      try {
        const receipt = await loadPremiumReceipt(ticket.id);
        if (receipt) urls.push(URL.createObjectURL(receipt));
        return [ticket.id, receipt ? urls[urls.length - 1] : ""] as const;
      } catch {
        return [ticket.id, ""] as const;
      }
    })).then((entries) => {
      if (active) setReceiptUrls(Object.fromEntries(entries.filter(([, url]) => url)) as Record<string, string>);
      else urls.forEach((url) => URL.revokeObjectURL(url));
    });
    return () => {
      active = false;
      urls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [isAdmin, tickets]);

  function saveTickets(next: PremiumDemoTicket[]) {
    setTickets(next);
    try {
      localStorage.setItem("nexus.premium-demo-tickets", JSON.stringify(next));
    } catch {
      notify(tr("تعذر حفظ بيانات المعاينة على هذا الجهاز."));
    }
  }

  return (
    <Modal onClose={onClose} label={tr("اشتراك بريميوم")} wide>
      <div className="premium-preview">
        <button type="button" className="premium-close" aria-label={tr("إغلاق")} onClick={onClose}><X size={18} /></button>
        {isAdmin ? (
          <div className="premium-admin">
            <div className="premium-demo-heading"><Shield size={18} /><div><b>{tr("طلبات البريميوم")}</b><small>{tr("الدخول للإدارة بحساب")}: @qsr</small></div></div>
            <div className="premium-admin-grant">
              <label>{tr("إدارة اشتراك مستخدم")}<input value={premiumTarget} onChange={(event) => setPremiumTarget(event.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ""))} placeholder={tr("اسم المستخدم")} /></label>
              <div className="premium-ticket-actions">
                <button type="button" className="primary" disabled={!premiumTarget} onClick={() => {
                  const ticket = tickets.find((item) => item.owner.toLowerCase() === premiumTarget);
                  if (!ticket?.ownerId) {
                    notify(tr("لا توجد طلبية لهذا المستخدم."));
                    return;
                  }
                  grantPremium(ticket.ownerId);
                  notify(tr("تم منح بريميوم للمستخدم لمدة شهر."));
                }}>{tr("منح بريميوم")}</button>
                <button type="button" className="outline-btn" disabled={!premiumTarget} onClick={() => {
                  const ticket = tickets.find((item) => item.owner.toLowerCase() === premiumTarget);
                  if (ticket?.ownerId) revokePremium(ticket.ownerId);
                  notify(tr("تم سحب بريميوم من المستخدم."));
                }}>{tr("سحب بريميوم")}</button>
              </div>
            </div>
            {tickets.length ? tickets.map((ticket) => (
              <div className="premium-ticket" key={ticket.id}>
                <div><b>{ticket.id}</b><small>@{ticket.owner} · {ticket.receiptName} · {ticket.createdAt}</small></div>
                <span className={"premium-ticket-status " + ticket.status}>{tr(ticket.status === "pending" ? "قيد المراجعة" : ticket.status === "approved" ? "مقبول" : "مرفوض")}</span>
                {receiptUrls[ticket.id] ? <img className="premium-receipt-image" src={receiptUrls[ticket.id]} alt={tr("صورة الإيصال")} /> : <small className="premium-receipt-missing">{tr("لم تُرفق صورة لهذا الطلب.")}</small>}
                {ticket.adminReply && <div className="premium-ticket-reply"><b>{tr("رد الإدارة")}</b><span>{ticket.adminReply}</span></div>}
                <div className="premium-ticket-reply-form">
                  <textarea value={replyDrafts[ticket.id] ?? ticket.adminReply ?? ""} onChange={(event) => setReplyDrafts((drafts) => ({ ...drafts, [ticket.id]: event.target.value }))} placeholder={tr("اكتب ردًا لصاحب الطلب")} />
                  <button type="button" className="outline-btn" onClick={() => {
                    const reply = (replyDrafts[ticket.id] ?? ticket.adminReply ?? "").trim();
                    saveTickets(tickets.map((item) => item.id === ticket.id ? { ...item, adminReply: reply } : item));
                    setReplyDrafts((drafts) => ({ ...drafts, [ticket.id]: reply }));
                    notify(tr("تم إرسال الرد لصاحب الطلب."));
                  }}>{tr("إرسال الرد")}</button>
                </div>
                {ticket.status === "pending" && <div className="premium-ticket-actions">
                  <button type="button" className="primary" onClick={() => {
                    saveTickets(tickets.map((item) => item.id === ticket.id ? { ...item, status: "approved" } : item));
                    grantPremium(ticket.ownerId);
                    notify(tr("تم قبول الطلب وتفعيل بريميوم للعميل لمدة شهر."));
                  }}>{tr("قبول الطلب")}</button>
                  <button type="button" className="outline-btn" onClick={() => saveTickets(tickets.map((item) => item.id === ticket.id ? { ...item, status: "rejected" } : item))}>{tr("رفض")}</button>
                </div>}
              </div>
            )) : <div className="premium-empty-ticket">{tr("لا توجد طلبات اشتراك بعد.")}</div>}
            <button type="button" className="outline-btn premium-reset" onClick={() => {
              for (const ticket of tickets) revokePremium(ticket.ownerId);
              saveTickets([]);
            }}>{tr("إعادة ضبط المعاينة")}</button>
            <div className="premium-demo-note">{tr("هذه لوحة معاينة محلية؛ حماية الإدارة الفعلية تتطلب صلاحيات قاعدة البيانات.")}</div>
          </div>
        ) : premiumActive ? (
          <>
            <div className="premium-hero">
              <div className="premium-crown"><Crown size={24} /></div>
              <span>{tr("NEXUS PREMIUM")}</span>
              <h2>{tr("اشتراكك مفعل")}</h2>
              <p>{tr("تم قبول طلبك. استمتع بمزايا بريميوم.")}</p>
              <div className="premium-active-pill"><Check size={14} /> {tr("بريميوم مفعل تجريبيًا")}</div>
              <div className="premium-price"><b>$5</b><span>{tr("شهريًا")} · 18.75 {tr("ريال سعودي")}</span></div>
            </div>
            {tickets.find((ticket) => ticket.ownerId === userId && ticket.adminReply)?.adminReply && (
              <div className="premium-pending-note">{tr("رد الإدارة")}: {tickets.find((ticket) => ticket.ownerId === userId && ticket.adminReply)?.adminReply}</div>
            )}
            <div className="premium-demo-features">
            <div className="premium-demo-heading"><Crown size={18} /><div><b>{tr("مزايا اشتراكك")}</b><small>{tr("مزايا البريميوم أصبحت متاحة لحسابك.")}</small></div></div>
            <div className="premium-demo-card"><b>{tr("سيرفرات أكثر وروابط دعوة قصيرة")}</b><small>{tr("حتى 15 سيرفرًا، مع إمكانية تخصيص رمز دعوة من 3 أو 4 أحرف عند الإنشاء.")}</small></div>
            <div className="premium-demo-card"><b>{tr("اسم مستخدم ثنائي")}</b><small>{tr("اختر اسم مستخدم مميزًا يبدأ من حرفين من إعدادات ملفك الشخصي.")}</small></div>
            <div className="premium-demo-card"><b>{tr("بانر فيديو متحرك")}</b><small>{tr("أضف فيديو MP4 إلى بانر ملفك الشخصي من صفحة الملف الشخصي.")}</small></div>
            <div className="premium-demo-card"><b>{tr("مقاطع أطول")}</b><small>{tr("أرسل مقاطع تصل إلى 15 ثانية.")}</small></div>
          </div>
          </>
        ) : (
          <div className="premium-payment">
            <div className="premium-hero">
              <div className="premium-crown"><Crown size={24} /></div>
              <span>{tr("NEXUS PREMIUM")}</span>
              <h2>{tr("اشترك في بريميوم")}</h2>
              <div className="premium-price"><b>$5</b><span>{tr("شهريًا")} · 18.75 {tr("ريال سعودي")}</span></div>
            </div>
            <h3>{tr("طريقة الاشتراك")}</h3>
            <p>{tr("حوّل قيمة الاشتراك إلى حساب مصرف الراجحي، ثم ارفع صورة الإيصال وأرسل طلبك للإدارة للمراجعة.")}</p>
            <div className="premium-iban">
              <small>{tr("آيبان الراجحي")}</small>
              <code dir="ltr">SA6080204075718222121013</code>
              <button type="button" className="outline-btn" onClick={async () => {
                try {
                  await navigator.clipboard.writeText("SA6080204075718222121013");
                  notify(tr("تم نسخ الآيبان"));
                } catch {
                  notify(tr("تعذر النسخ تلقائيًا."));
                }
              }}>{tr("نسخ")}</button>
            </div>
            <label className="premium-upload">
              <Upload size={17} />
              <span>{receiptName || tr("إرفاق صورة الإيصال")}</span>
              <input type="file" accept="image/*" onChange={(event) => {
                const file = event.target.files?.[0] ?? null;
                setReceiptFile(file);
                setReceiptName(file?.name ?? "");
              }} />
            </label>
            <button type="button" className="primary premium-submit" disabled={!receiptFile || submittingTicket || tickets.some((ticket) => ticket.ownerId === userId && ticket.status === "pending")} onClick={() => {
              if (!receiptFile) return;
              const ticket: PremiumDemoTicket = { id: `DEMO-${Date.now().toString(36).toUpperCase()}`, ownerId: userId, owner: username ?? "preview-user", receiptName, status: "pending", createdAt: new Date().toLocaleString() };
              setSubmittingTicket(true);
              void savePremiumReceipt(ticket.id, receiptFile).then(() => {
                saveTickets([ticket, ...tickets]);
                setReceiptName("");
                setReceiptFile(null);
                notify(tr("تم إرسال تذكرة تجريبية للمراجعة."));
              }).catch(() => {
                notify(tr("تعذر حفظ صورة الإيصال على هذا الجهاز."));
              }).finally(() => setSubmittingTicket(false));
            }}>{submittingTicket ? tr("جارٍ الإرسال…") : tr("إرسال طلب الاشتراك")}</button>
            <small className="premium-admin-note">{tr("يراجع الطلب والإيصال حساب الإدارة: @qsr")}</small>
            {tickets.some((ticket) => ticket.ownerId === userId && ticket.status === "pending") && (
              <div className="premium-pending-note">{tr("طلبك قيد المراجعة. ستظهر صفحة الاشتراك بعد موافقة الإدارة.")}{tickets.find((ticket) => ticket.ownerId === userId && ticket.status === "pending")?.adminReply && <p>{tr("رد الإدارة")}: {tickets.find((ticket) => ticket.ownerId === userId && ticket.status === "pending")?.adminReply}</p>}</div>
            )}
            <div className="premium-demo-note">{tr("معاينة فقط: التذكرة محفوظة محليًا ولا تصل للإدارة فعليًا.")}</div>
            {tickets.some((ticket) => ticket.ownerId === userId && ticket.status === "rejected") && (
              <div className="premium-pending-note">{tr("تم رفض طلبك. يمكنك رفع إيصال جديد لإعادة التقديم.")}{tickets.find((ticket) => ticket.ownerId === userId && ticket.status === "rejected")?.adminReply && <p>{tr("رد الإدارة")}: {tickets.find((ticket) => ticket.ownerId === userId && ticket.status === "rejected")?.adminReply}</p>}</div>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}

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

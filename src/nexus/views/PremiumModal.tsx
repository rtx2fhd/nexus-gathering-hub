import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Modal, useNotify } from "../lib/ui";

const db = supabase as any;
type Req = { id: string; user_id: string; receipt_path: string; message: string; status: string; admin_reply: string | null; url?: string };
type User = { id: string; username: string; display_name: string; email: string; premium_until: string | null };
const STATUS: Record<string, string> = { pending: "قيد المراجعة", approved: "مقبول", rejected: "مرفوض" };
const active = (d?: string | null) => !!d && Date.parse(d) > Date.now();

export function PremiumPreviewModal({ onClose, userId }: { onClose: () => void; username?: string | undefined; userId: string }) {
  const notify = useNotify();
  const [admin, setAdmin] = useState(false);
  const [tab, setTab] = useState<"req" | "users">("req");
  const [reqs, setReqs] = useState<Req[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [until, setUntil] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [msg, setMsg] = useState("");
  const [search, setSearch] = useState("");
  const [replies, setReplies] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const { data: isAdmin } = await db.rpc("is_admin");
    setAdmin(!!isAdmin);
    let q = db.from("premium_requests").select("*").order("created_at", { ascending: false });
    if (!isAdmin) q = q.eq("user_id", userId);
    const { data, error } = await q;
    if (error) return notify("تعذر تحميل الطلبات");
    setReqs(await Promise.all((data as Req[]).map(async (r) => {
      const { data: s } = await db.storage.from("receipts").createSignedUrl(r.receipt_path, 3600);
      return { ...r, url: s?.signedUrl };
    })));
    if (isAdmin) setUsers((await db.rpc("admin_list_users")).data ?? []);
    const { data: m } = await db.from("premium_memberships").select("premium_until").eq("user_id", userId).maybeSingle();
    setUntil(m?.premium_until ?? null);
  }, [userId]);

  useEffect(() => { void load(); }, [load]);

  async function run(fn: string, args: object) {
    setBusy(true);
    const { error } = await db.rpc(fn, args);
    notify(error ? "تعذر تنفيذ العملية" : "تم");
    await load();
    setBusy(false);
  }

  async function send() {
    if (!file) return;
    setBusy(true);
    const path = `${userId}/${crypto.randomUUID()}.${file.name.split(".").pop()}`;
    let { error } = await db.storage.from("receipts").upload(path, file);
    if (!error) ({ error } = await db.from("premium_requests").insert({ user_id: userId, receipt_path: path, message: msg }));
    notify(error ? "تعذر إرسال الطلب" : "تم إرسال طلبك");
    if (!error) { setFile(null); setMsg(""); }
    await load();
    setBusy(false);
  }

  const name = (id: string) => users.find((u) => u.id === id)?.username ?? "";
  const card = (r: Req) => (
    <div className="premium-ticket" key={r.id}>
      <div><b>{admin ? "@" + name(r.user_id) : "طلبك"}</b><small>{r.message}</small></div>
      <span className={"premium-ticket-status " + r.status}>{STATUS[r.status]}</span>
      {r.url && <a href={r.url} target="_blank" rel="noreferrer"><img className="premium-receipt-image" src={r.url} alt="الإيصال" /></a>}
      {r.admin_reply && <div className="premium-ticket-reply"><b>رد الإدارة</b><span>{r.admin_reply}</span></div>}
      {admin && r.status === "pending" && (
        <div className="premium-ticket-reply-form">
          <textarea maxLength={500} placeholder="رد لصاحب الطلب" value={replies[r.id] ?? ""} onChange={(e) => setReplies({ ...replies, [r.id]: e.target.value })} />
          <button type="button" className="primary" disabled={busy} onClick={() => void run("admin_review_request", { _id: r.id, _approve: true, _reply: replies[r.id] ?? "" })}>قبول</button>
          <button type="button" className="outline-btn" disabled={busy} onClick={() => void run("admin_review_request", { _id: r.id, _approve: false, _reply: replies[r.id] ?? "" })}>رفض</button>
        </div>
      )}
    </div>
  );

  return (
    <Modal onClose={onClose} label="اشتراك بريميوم" wide>
      {admin ? (
        <div className="premium-admin">
          <h2>لوحة الإدارة</h2>
          <div className="chips">
            <button type="button" className={"chip" + (tab === "req" ? " on" : "")} onClick={() => setTab("req")}>الطلبات</button>
            <button type="button" className={"chip" + (tab === "users" ? " on" : "")} onClick={() => setTab("users")}>الحسابات ({users.length})</button>
          </div>
          {tab === "req" ? (reqs.length ? reqs.map(card) : <p>لا توجد طلبات.</p>) : (
            <>
              <input placeholder="ابحث باليوزر أو الإيميل" value={search} onChange={(e) => setSearch(e.target.value.toLowerCase())} />
              {users.filter((u) => (u.username + u.email + u.display_name).toLowerCase().includes(search)).map((u) => (
                <div className="premium-ticket" key={u.id}>
                  <div><b>{u.display_name} @{u.username}</b><small>{u.email}{active(u.premium_until) && " · بريميوم حتى " + new Date(u.premium_until!).toLocaleDateString()}</small></div>
                  <div className="premium-ticket-actions">
                    <button type="button" className="primary" disabled={busy} onClick={() => void run("admin_set_premium", { _user: u.id, _days: 30 })}>منح شهر</button>
                    {active(u.premium_until) && <button type="button" className="outline-btn" disabled={busy} onClick={() => void run("admin_set_premium", { _user: u.id, _days: 0 })}>سحب</button>}
                  </div>
                </div>
              ))}
            </>
          )}
        </div>
      ) : (
        <div className="premium-payment">
          <h2>NEXUS PREMIUM</h2>
          <p>$5 شهريًا (18.75 ريال)</p>
          {active(until) ? <p>اشتراكك مفعل حتى {new Date(until!).toLocaleDateString()}</p> : !reqs.some((r) => r.status === "pending") && (
            <>
              <p>حوّل المبلغ على الراجحي ثم أرفق صورة الإيصال.</p>
              <div className="premium-iban"><small>آيبان الراجحي</small><code dir="ltr">SA6080204075718222121013</code></div>
              <input type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
              <textarea maxLength={500} placeholder="رسالة للإدارة" value={msg} onChange={(e) => setMsg(e.target.value)} />
              <button type="button" className="primary premium-submit" disabled={!file || busy} onClick={() => void send()}>إرسال الطلب</button>
            </>
          )}
          {reqs.map(card)}
        </div>
      )}
    </Modal>
  );
}

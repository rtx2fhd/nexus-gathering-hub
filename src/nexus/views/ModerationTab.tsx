import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Modal, useNotify } from "../lib/ui";

const db = supabase as any;
const DURATIONS: [string, number | null][] = [["ساعة", 1], ["يوم", 24], ["أسبوع", 168], ["شهر", 720], ["دائم", null]];

export function ModerationTab() {
  const notify = useNotify();
  const [open, setOpen] = useState(false);
  const [admin, setAdmin] = useState(false);
  const [reports, setReports] = useState<any[]>([]);
  const [users, setUsers] = useState<any[]>([]);
  const [bans, setBans] = useState<any[]>([]);
  const [search, setSearch] = useState("");
  const [target, setTarget] = useState("");
  const [reason, setReason] = useState("");
  const [hours, setHours] = useState("24");

  async function load() {
    const { data } = await db.rpc("is_admin");
    setAdmin(!!data);
    if (!data) return;
    setReports((await db.rpc("admin_reports")).data ?? []);
    setUsers((await db.rpc("admin_list_users")).data ?? []);
    setBans((await db.rpc("admin_bans")).data ?? []);
  }
  useEffect(() => { if (open) void load(); }, [open]);

  async function run(fn: string, args: object) {
    const { error } = await db.rpc(fn, args);
    notify(error ? "تعذر تنفيذ العملية" : "تم");
    await load();
    return !error;
  }

  const ban = (id: string) => void run("admin_ban", { _user: id, _hours: hours === "null" ? null : Number(hours) });
  const banOf = (id: string) => bans.find((b) => b.user_id === id);
  const actions = (id: string) => (
    <div className="premium-ticket-actions">
      <button type="button" className="danger-btn" onClick={() => ban(id)}>باند</button>
      {banOf(id) && <button type="button" className="outline-btn" onClick={() => void run("admin_ban", { _user: id, _hours: 0 })}>شيل الباند</button>}
    </div>
  );

  return (
    <>
      <button type="button" className="tab" onClick={() => setOpen(true)}>إبلاغ</button>
      {open && (
        <Modal onClose={() => setOpen(false)} label="الإبلاغ" wide>
          {!admin ? (
            <>
              <h2>إبلاغ عن مستخدم</h2>
              <input placeholder="يوزر المستخدم" value={target} onChange={(e) => setTarget(e.target.value.replace("@", ""))} />
              <textarea maxLength={500} placeholder="وش صار؟" value={reason} onChange={(e) => setReason(e.target.value)} />
              <button type="button" className="primary full" disabled={!target.trim() || reason.trim().length < 3}
                onClick={() => void run("report_user", { _username: target, _reason: reason }).then((ok) => { if (ok) { setTarget(""); setReason(""); } })}>
                إرسال البلاغ
              </button>
            </>
          ) : (
            <>
              <h2>البلاغات ({reports.length})</h2>
              <label>مدة الباند
                <select value={hours} onChange={(e) => setHours(e.target.value)}>
                  {DURATIONS.map(([label, h]) => <option key={label} value={String(h)}>{label}</option>)}
                </select>
              </label>
              {reports.map((r) => (
                <div className="premium-ticket" key={r.id}>
                  <div><b>@{r.target}</b><small>{r.reason} · من @{r.reporter}</small></div>
                  {actions(r.target_id)}
                  <button type="button" className="outline-btn" onClick={() => void run("admin_close_report", { _id: r.id })}>إغلاق البلاغ</button>
                </div>
              ))}
              <h3>الحسابات</h3>
              <input placeholder="ابحث باليوزر" value={search} onChange={(e) => setSearch(e.target.value.toLowerCase())} />
              {users.filter((u) => (search ? (u.username + u.display_name).toLowerCase().includes(search) : banOf(u.id))).map((u) => (
                <div className="premium-ticket" key={u.id}>
                  <div><b>{u.display_name} @{u.username}</b>
                    <small>{banOf(u.id) ? "متبند حتى " + new Date(banOf(u.id).banned_until).toLocaleString() : ""}</small>
                  </div>
                  {actions(u.id)}
                </div>
              ))}
            </>
          )}
        </Modal>
      )}
    </>
  );
}

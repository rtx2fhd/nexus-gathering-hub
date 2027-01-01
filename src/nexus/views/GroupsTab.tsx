import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useCall } from "../call/CallProvider";
import { Modal, useNotify } from "../lib/ui";

const db = supabase as any;

export function GroupsTab() {
  const notify = useNotify();
  const call = useCall();
  const [open, setOpen] = useState(false);
  const [groups, setGroups] = useState<any[]>([]);
  const [group, setGroup] = useState<any>(null);
  const [friends, setFriends] = useState<any[]>([]);
  const [people, setPeople] = useState<any[]>([]);
  const [messages, setMessages] = useState<any[]>([]);
  const [picked, setPicked] = useState<string[]>([]);
  const [name, setName] = useState("");
  const [text, setText] = useState("");

  async function loadList() {
    const g = await db.from("group_chats").select("*").order("created_at", { ascending: false });
    const f = await db.rpc("my_friends");
    setGroups(g.data ?? []);
    setFriends(f.data ?? []);
  }

  async function loadChat(id: string) {
    const p = await db.rpc("group_people", { _group: id });
    const m = await db.from("group_messages").select("*").eq("group_id", id).order("created_at", { ascending: false }).limit(100);
    setPeople(p.data ?? []);
    setMessages((m.data ?? []).reverse());
  }

  useEffect(() => { if (open) void loadList(); }, [open]);

  useEffect(() => {
    if (!open || !group) return;
    setMessages([]);
    setPeople([]);
    void loadChat(group.id);
    const ch = supabase
      .channel(`group-${group.id}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "group_messages", filter: `group_id=eq.${group.id}` }, () => void loadChat(group.id))
      .subscribe();
    return () => { void supabase.removeChannel(ch); };
  }, [open, group?.id]);

  async function run(fn: string, args: object) {
    const { data, error } = await db.rpc(fn, args);
    if (error) notify("تعذر تنفيذ العملية");
    return { data, ok: !error };
  }

  async function create() {
    const r = await run("create_group", { _name: name, _members: picked });
    if (!r.ok) return;
    setName("");
    setPicked([]);
    await loadList();
  }

  async function send() {
    const content = text.trim();
    if (!content) return;
    const { error } = await db.from("group_messages").insert({ group_id: group.id, content });
    if (error) return notify("تعذر الإرسال");
    setText("");
    await loadChat(group.id);
  }

  const who = (id: string) => people.find((p) => p.id === id)?.display_name ?? "عضو سابق";
  const close = () => { setOpen(false); setGroup(null); };

  return (
    <>
      <button type="button" className="tab" onClick={() => setOpen(true)}>القروبات</button>
      {open && (
        <Modal onClose={close} label="القروبات" wide>
          {!group ? (
            <>
              <h2>القروبات</h2>
              {groups.map((g) => (
                <button type="button" key={g.id} className="outline-btn full" onClick={() => setGroup(g)}>{g.name}</button>
              ))}
              <h3>قروب جديد</h3>
              <input maxLength={40} placeholder="اسم القروب" value={name} onChange={(e) => setName(e.target.value)} />
              {friends.map((f) => (
                <button type="button" key={f.id} className={"chip" + (picked.includes(f.id) ? " on" : "")}
                  onClick={() => setPicked(picked.includes(f.id) ? picked.filter((x) => x !== f.id) : [...picked, f.id])}>
                  {picked.includes(f.id) ? "✓ " : ""}{f.display_name}
                </button>
              ))}
              <button type="button" className="primary full" disabled={!name.trim() || !picked.length || picked.length > 9} onClick={() => void create()}>إنشاء القروب</button>
            </>
          ) : (
            <>
              <button type="button" className="outline-btn" onClick={() => setGroup(null)}>رجوع</button>
              <h2>{group.name}</h2>
              <p className="muted">{people.map((p) => p.display_name).join("، ")}</p>
              <button type="button" className="primary full" onClick={async () => {
  if (call.room) return notify("أنت في مكالمة بالفعل");
  call.joinChannel({ id: group.id, name: group.name });
  const { data } = await supabase.auth.getUser();
  const me = data.user?.id;
  const rows = people.filter((p) => p.id !== me).map((p) => ({ room_id: `channel:${group.id}`, from_id: me, to_id: p.id, kind: "ring", payload: { video: false } }));
  if (rows.length) await db.from("call_signals").insert(rows);
  close();
}}>📞 اتصال بالقروب</button>
  if (call.room) return notify("أنت في مكالمة بالفعل");
  call.joinChannel({ id: group.id, name: group.name });
  const { data } = await supabase.auth.getUser();
  const me = data.user?.id;
  const rows = people.filter((p) => p.id !== me).map((p) => ({ room_id: `channel:${group.id}`, from_id: me, to_id: p.id, kind: "ring", payload: { video: false } }));
  if (rows.length) await db.from("call_signals").insert(rows);
  close();
}}>📞 اتصال بالقروب</button>
              <div style={{ maxHeight: "40vh", overflowY: "auto", display: "grid", gap: 8, margin: "12px 0" }}>
                {messages.map((m) => (
                  <div key={m.id}><b>{who(m.sender_id)}</b><div style={{ whiteSpace: "pre-wrap", wordBreak: "break-word" }}>{m.content}</div></div>
                ))}
                {!messages.length && <p>ما فيه رسائل.</p>}
              </div>
              <input maxLength={4000} placeholder="اكتب رسالة" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void send(); }} />
              <button type="button" className="primary full" onClick={() => void send()}>إرسال</button>
              <h3>إضافة صديق</h3>
              {friends.filter((f) => !people.some((p) => p.id === f.id)).map((f) => (
                <button type="button" key={f.id} className="chip" onClick={() => void run("add_group_member", { _group: group.id, _user: f.id }).then(() => loadChat(group.id))}>+ {f.display_name}</button>
              ))}
              <button type="button" className="danger-btn full" onClick={() => void run("leave_group", { _group: group.id }).then((r) => { if (r.ok) { setGroup

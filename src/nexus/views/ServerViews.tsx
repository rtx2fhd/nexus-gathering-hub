import { useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Bot as BotIcon, Copy, LogOut, Plus, Trash2, UserMinus, Volume2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import type { Bot, Channel, MemberRow, Server } from "../lib/data";
import { ROLE_LABEL, arError, canKick, canManageServer, canSetRole, channelRoom, type Role } from "../lib/rules";
import { Avatar, Modal, Toggle, useNotify } from "../lib/ui";

export function HashIcon() {
  return <span className="hash">#</span>;
}

export function NoServer({ onCreate, onJoin, what }: { onCreate: () => void; onJoin: () => void; what: string }) {
  return (
    <div className="empty-block">
      <b>اختر سيرفرًا أولًا</b>
      <span>{what} تتبع سيرفرًا محددًا. افتح سيرفرًا من الشريط الجانبي، أو أنشئ واحدًا، أو انضم برمز دعوة.</span>
      <div className="chips" style={{ marginTop: 8 }}>
        <button className="primary" onClick={onCreate}>
          إنشاء سيرفر <Plus size={16} />
        </button>
        <button className="outline-btn" onClick={onJoin}>
          الانضمام برمز دعوة
        </button>
      </div>
    </div>
  );
}

/* ---------- Channels ---------- */
type ChannelsProps = {
  server: Server;
  channels: Channel[];
  counts: Record<string, number>;
  myRole: string | null;
  activeRoom: string | null;
  onOpen: (c: Channel) => void;
  onJoin: (c: Channel) => void;
  onAdd: (kind: "text" | "voice") => void;
};
export function ChannelsView({ server, channels, counts, myRole, activeRoom, onOpen, onJoin, onAdd }: ChannelsProps) {
  const notify = useNotify();
  const qc = useQueryClient();
  const manage = canManageServer(myRole);

  async function remove(c: Channel) {
    if (!window.confirm(`حذف القناة «${c.name}» وكل رسائلها؟`)) return;
    const { error } = await supabase.from("channels").delete().eq("id", c.id);
    notify(error ? arError(error) : "تم حذف القناة");
    await qc.invalidateQueries({ queryKey: ["channels", server.id] });
  }

  return (
    <section className="content">
      <p className="eyebrow">SERVER / CHANNELS</p>
      <h1>
        قنوات {server.name}
        <span className="accent">.</span>
      </h1>
      <div className="channel-grid">
        {channels.map((c) => {
          const n = counts[channelRoom(c.id)] ?? 0;
          const inRoom = activeRoom === channelRoom(c.id);
          return (
            <div className="channel-card glass" key={c.id} data-testid="channel-card">
              <div className="channel-symbol">{c.kind === "voice" ? <Volume2 /> : <HashIcon />}</div>
              <div>
                <b>{c.name}</b>
                <small>{c.kind === "voice" ? (n > 0 ? `قناة صوتية · ${n} متصل` : "قناة صوتية") : "قناة نصية"}</small>
              </div>
              <div className="card-actions">
                {manage && (
                  <button className="icon-btn" aria-label={"حذف القناة " + c.name} onClick={() => void remove(c)}>
                    <Trash2 size={15} />
                  </button>
                )}
                <button className="outline-btn" disabled={inRoom} onClick={() => (c.kind === "voice" ? onJoin(c) : onOpen(c))}>
                  {c.kind === "voice" ? (inRoom ? "أنت هنا" : "انضمام") : "فتح"}
                </button>
              </div>
            </div>
          );
        })}
      </div>
      {manage ? (
        <div className="chips">
          <button className="outline-btn" onClick={() => onAdd("text")}>
            <Plus size={16} /> إضافة قناة نصية
          </button>
          <button className="outline-btn" onClick={() => onAdd("voice")}>
            <Plus size={16} /> إضافة قناة صوتية
          </button>
        </div>
      ) : (
        <div className="empty-note">إضافة القنوات وحذفها متاحة للمالك والمشرفين فقط.</div>
      )}
    </section>
  );
}

export function AddChannelModal({ serverId, kind: initial, count, onClose }: { serverId: string; kind: "text" | "voice"; count: number; onClose: () => void }) {
  const notify = useNotify();
  const qc = useQueryClient();
  const [name, setName] = useState("");
  const [kind, setKind] = useState(initial);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    const { error } = await supabase.from("channels").insert({ server_id: serverId, name: name.trim(), kind, position: count });
    if (error) {
      notify(arError(error));
      return;
    }
    await qc.invalidateQueries({ queryKey: ["channels", serverId] });
    notify("تمت إضافة القناة");
    onClose();
  }
  return (
    <Modal onClose={onClose} label="إضافة قناة">
      <h2>إضافة قناة</h2>
      <form onSubmit={submit}>
        <label>
          اسم القناة
          <input className="rtl" autoFocus required maxLength={40} value={name} onChange={(e) => setName(e.target.value)} placeholder="مثال: إعلانات" />
        </label>
        <div className="chips">
          <button type="button" className={"chip" + (kind === "text" ? " on" : "")} onClick={() => setKind("text")}>
            # نصية
          </button>
          <button type="button" className={"chip" + (kind === "voice" ? " on" : "")} onClick={() => setKind("voice")}>
            صوتية
          </button>
        </div>
        <button className="primary full" style={{ marginTop: 16 }}>
          إضافة
        </button>
      </form>
    </Modal>
  );
}

/* ---------- Members and permissions ---------- */
type MembersProps = { me: string; server: Server; members: MemberRow[]; myRole: string | null; onGone: () => void; onProfile: (id: string) => void };
export function MembersView({ me, server, members, myRole, onGone, onProfile }: MembersProps) {
  const notify = useNotify();
  const qc = useQueryClient();
  const [name, setName] = useState(server.name);
  const manage = canManageServer(myRole);
  const refresh = () =>
    Promise.all([qc.invalidateQueries({ queryKey: ["members", server.id] }), qc.invalidateQueries({ queryKey: ["servers"] })]);

  async function setRole(userId: string, role: Role) {
    const { error } = await supabase.rpc("set_member_role", { _server: server.id, _user: userId, _role: role });
    notify(error ? arError(error) : "تم تحديث الصلاحية");
    await refresh();
  }
  async function kick(m: MemberRow) {
    if (!window.confirm(`إزالة ${m.profile?.display_name ?? "العضو"} من السيرفر؟`)) return;
    const { error } = await supabase.from("server_members").delete().eq("server_id", server.id).eq("user_id", m.user_id);
    notify(error ? arError(error) : "تمت إزالة العضو");
    await refresh();
  }
  async function leave() {
    if (!window.confirm("مغادرة هذا السيرفر؟")) return;
    const { error } = await supabase.from("server_members").delete().eq("server_id", server.id).eq("user_id", me);
    if (error) {
      notify(arError(error));
      return;
    }
    await refresh();
    notify("غادرت السيرفر");
    onGone();
  }
  async function destroy() {
    if (!window.confirm(`حذف السيرفر «${server.name}» نهائيًا مع كل قنواته ورسائله؟`)) return;
    const { error } = await supabase.from("servers").delete().eq("id", server.id);
    if (error) {
      notify(arError(error));
      return;
    }
    await refresh();
    notify("تم حذف السيرفر");
    onGone();
  }
  async function rename(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    const { error } = await supabase.from("servers").update({ name: name.trim() }).eq("id", server.id);
    notify(error ? arError(error) : "تم تحديث اسم السيرفر");
    await refresh();
  }
  async function copyInvite() {
    try {
      await navigator.clipboard.writeText(server.invite_code);
      notify("تم نسخ رمز الدعوة");
    } catch {
      notify("رمز الدعوة: " + server.invite_code);
    }
  }

  return (
    <section className="content">
      <p className="eyebrow">SERVER / MEMBERS</p>
      <h1>
        الأعضاء والصلاحيات<span className="accent">.</span>
      </h1>
      <div className="panel glass">
        <div className="panel-head">
          <div className="grow">
            <b>رمز الدعوة</b>
            <small>شاركه مع من تريد دعوته. يدخله من زر الاستكشاف في الشريط الجانبي.</small>
          </div>
          <div className="invite-box">
            <span className="code" data-testid="invite-code">{server.invite_code}</span>
            <button className="outline-btn" onClick={() => void copyInvite()}>
              <Copy size={14} /> نسخ
            </button>
          </div>
        </div>
        {manage && (
          <form onSubmit={rename} className="field">
            اسم السيرفر
            <div className="invite-box">
              <input style={{ flex: 1, minWidth: 140 }} maxLength={50} value={name} onChange={(e) => setName(e.target.value)} aria-label="اسم السيرفر" />
              <button className="outline-btn">حفظ الاسم</button>
            </div>
          </form>
        )}
      </div>

      <div className="section-title">الأعضاء ({members.length})</div>
      <div className="friend-list">
        {members.map((m) => {
          const editable = m.user_id !== me && (["admin", "moderator", "member"] as Role[]).some((r) => canSetRole(myRole, m.role, r));
          return (
            <div className="friend-row" key={m.user_id} data-testid="member-row" style={{ flexWrap: "wrap" }}>
              <button style={{ background: "none", padding: 0 }} aria-label={"ملف " + (m.profile?.display_name ?? "عضو")} onClick={() => onProfile(m.user_id)}>
                <Avatar profile={m.profile} />
              </button>
              <div className="friend-info">
                <b>
                  {m.profile?.display_name ?? "عضو"} {m.user_id === me && <span className="hint">(أنت)</span>}
                </b>
                <small>@{m.profile?.username ?? "member"}</small>
              </div>
              <span className={"badge " + m.role}>{ROLE_LABEL[m.role as Role] ?? m.role}</span>
              <div className="row-actions">
                {editable && (
                  <div className="chips" role="group" aria-label="صلاحية العضو">
                    {(["member", "moderator", "admin"] as Role[]).map((r) => (
                      <button
                        key={r}
                        className={"chip" + (m.role === r ? " on" : "")}
                        disabled={!canSetRole(myRole, m.role, r)}
                        onClick={() => m.role !== r && void setRole(m.user_id, r)}
                      >
                        {ROLE_LABEL[r]}
                      </button>
                    ))}
                  </div>
                )}
                {m.user_id !== me && canKick(myRole, m.role) && (
                  <button className="icon-btn danger" aria-label="إزالة العضو" onClick={() => void kick(m)}>
                    <UserMinus size={16} />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
      <div className="empty-note">
        المالك والمشرفون يديرون القنوات والبوتات والأدوار. المراقبون يحذفون الرسائل ويزيلون الأعضاء.
      </div>
      <div style={{ marginTop: 20 }}>
        {myRole === "owner" ? (
          <button className="danger-btn" onClick={() => void destroy()}>
            <Trash2 size={15} /> حذف السيرفر
          </button>
        ) : (
          <button className="danger-btn" onClick={() => void leave()}>
            <LogOut size={15} /> مغادرة السيرفر
          </button>
        )}
      </div>
    </section>
  );
}

/* ---------- Bots ---------- */
type BotsProps = { me: string; server: Server; bots: Bot[]; channels: Channel[]; myRole: string | null };
export function BotsView({ me, server, bots, channels, myRole }: BotsProps) {
  const notify = useNotify();
  const qc = useQueryClient();
  const manage = canManageServer(myRole);
  const [adding, setAdding] = useState(false);
  const refresh = () => qc.invalidateQueries({ queryKey: ["bots", server.id] });
  const textChannels = channels.filter((c) => c.kind === "text");

  async function patchBot(id: string, patch: { enabled?: boolean; channel_id?: string | null }) {
    const { error } = await supabase.from("bots").update(patch).eq("id", id);
    if (error) notify(arError(error));
    await refresh();
  }
  async function removeBot(b: Bot) {
    if (!window.confirm(`حذف البوت «${b.name}» وكل أوامره؟`)) return;
    const { error } = await supabase.from("bots").delete().eq("id", b.id);
    notify(error ? arError(error) : "تم حذف البوت");
    await refresh();
  }
  async function patchCommand(id: string, patch: { enabled?: boolean; min_role?: string }) {
    const { error } = await supabase.from("bot_commands").update(patch).eq("id", id);
    if (error) notify(arError(error));
    await refresh();
  }
  async function removeCommand(id: string) {
    const { error } = await supabase.from("bot_commands").delete().eq("id", id);
    if (error) notify(arError(error));
    await refresh();
  }

  return (
    <section className="content">
      <p className="eyebrow">AUTOMATION / INTEGRATIONS</p>
      <h1>
        بوتات السيرفر<span className="accent">.</span>
      </h1>
      <div className="bot-panel glass">
        <BotIcon size={35} style={{ margin: "0 auto" }} />
        <h3>خلّ مجتمعك أذكى</h3>
        <p className="muted">
          أضف بوتًا وعرّف أوامره. عندما يكتب عضو الأمر في قناة نصية يردّ البوت تلقائيًا من الخادم، حسب صلاحية كل أمر.
        </p>
        {manage ? (
          <button className="primary" onClick={() => setAdding(true)}>
            إضافة بوت <Plus size={16} />
          </button>
        ) : (
          <p className="hint">إدارة البوتات متاحة للمالك والمشرفين فقط.</p>
        )}
      </div>

      {bots.map((b) => (
        <div className="panel glass" key={b.id} data-testid="bot-card">
          <div className="panel-head">
            <Avatar name={b.name} color={b.color} />
            <div className="grow">
              <b>
                {b.name} <span className="badge bot">بوت</span>
              </b>
              <small>{b.description || "بدون وصف"}</small>
            </div>
            <span className="hint">{b.enabled ? "مفعّل" : "متوقف"}</span>
            <Toggle on={b.enabled} disabled={!manage} label={"تفعيل البوت " + b.name} onChange={(v) => void patchBot(b.id, { enabled: v })} />
            {manage && (
              <button className="icon-btn danger" aria-label={"حذف البوت " + b.name} onClick={() => void removeBot(b)}>
                <Trash2 size={15} />
              </button>
            )}
          </div>
          <div className="section-title" style={{ marginTop: 16 }}>أين يعمل البوت</div>
          <div className="chips" role="group" aria-label="قنوات البوت">
            <button className={"chip" + (b.channel_id === null ? " on" : "")} disabled={!manage} onClick={() => void patchBot(b.id, { channel_id: null })}>
              كل القنوات النصية
            </button>
            {textChannels.map((c) => (
              <button key={c.id} className={"chip" + (b.channel_id === c.id ? " on" : "")} disabled={!manage} onClick={() => void patchBot(b.id, { channel_id: c.id })}>
                # {c.name}
              </button>
            ))}
          </div>
          <div className="section-title" style={{ marginTop: 16 }}>الأوامر ({b.bot_commands.length})</div>
          {b.bot_commands.map((c) => (
            <div className="cmd-row" key={c.id} data-testid="command-row">
              <div style={{ minWidth: 0 }}>
                <code>
                  {b.prefix}
                  {c.command}
                </code>
                <p>{c.response}</p>
              </div>
              <div className="cmd-side">
                <div className="chips" role="group" aria-label="من يستخدم الأمر">
                  {(["member", "moderator", "admin", "owner"] as Role[]).map((r) => (
                    <button key={r} className={"chip" + (c.min_role === r ? " on" : "")} disabled={!manage} onClick={() => c.min_role !== r && void patchCommand(c.id, { min_role: r })}>
                      {r === "member" ? "الجميع" : ROLE_LABEL[r] + "+"}
                    </button>
                  ))}
                </div>
                <Toggle on={c.enabled} disabled={!manage} label={"تفعيل الأمر " + c.command} onChange={(v) => void patchCommand(c.id, { enabled: v })} />
                {manage && (
                  <button className="icon-btn danger" aria-label={"حذف الأمر " + c.command} onClick={() => void removeCommand(c.id)}>
                    <Trash2 size={15} />
                  </button>
                )}
              </div>
            </div>
          ))}
          {b.bot_commands.length === 0 && <div className="empty-note">لا أوامر بعد.</div>}
          {manage && <AddCommand bot={b} onDone={refresh} />}
        </div>
      ))}
      {bots.length === 0 && <div className="empty-note">لا توجد بوتات في هذا السيرفر بعد.</div>}
      {adding && <AddBotModal me={me} serverId={server.id} onClose={() => setAdding(false)} />}
    </section>
  );
}

function AddCommand({ bot, onDone }: { bot: Bot; onDone: () => Promise<unknown> }) {
  const notify = useNotify();
  const [command, setCommand] = useState("");
  const [response, setResponse] = useState("");
  async function submit(e: FormEvent) {
    e.preventDefault();
    const { error } = await supabase.from("bot_commands").insert({ bot_id: bot.id, command: command.trim(), response: response.trim() });
    if (error) {
      notify(arError(error));
      return;
    }
    setCommand("");
    setResponse("");
    notify("تمت إضافة الأمر");
    await onDone();
  }
  return (
    <form onSubmit={submit} style={{ borderTop: "1px solid #ffffff0d", marginTop: 6 }}>
      <div className="form-grid">
        <label className="field">
          الأمر (بدون {bot.prefix})
          <input className="ltr" required maxLength={24} pattern="\S+" value={command} onChange={(e) => setCommand(e.target.value.replace(/\s/g, ""))} placeholder="hello" />
        </label>
        <label className="field">
          ردّ البوت
          <input required maxLength={1000} value={response} onChange={(e) => setResponse(e.target.value)} placeholder="أهلًا {user} في {server}" />
        </label>
      </div>
      <div className="hint" style={{ marginBottom: 10 }}>
        يمكن استخدام {"{user}"} لاسم العضو و {"{server}"} لاسم السيرفر.
      </div>
      <button className="outline-btn">
        <Plus size={15} /> إضافة أمر
      </button>
    </form>
  );
}

function AddBotModal({ me, serverId, onClose }: { me: string; serverId: string; onClose: () => void }) {
  const notify = useNotify();
  const qc = useQueryClient();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [prefix, setPrefix] = useState("!");
  async function submit(e: FormEvent) {
    e.preventDefault();
    const { error } = await supabase
      .from("bots")
      .insert({ server_id: serverId, name: name.trim(), description: description.trim(), prefix: prefix.trim() || "!", created_by: me });
    if (error) {
      notify(arError(error));
      return;
    }
    await qc.invalidateQueries({ queryKey: ["bots", serverId] });
    notify("تمت إضافة البوت");
    onClose();
  }
  return (
    <Modal onClose={onClose} label="إضافة بوت">
      <h2>إضافة بوت</h2>
      <form onSubmit={submit}>
        <label>
          اسم البوت
          <input className="rtl" autoFocus required maxLength={32} value={name} onChange={(e) => setName(e.target.value)} placeholder="مثال: مساعد NEXUS" />
        </label>
        <label>
          الوصف
          <input className="rtl" maxLength={200} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="ماذا يفعل هذا البوت؟" />
        </label>
        <label>
          بادئة الأوامر
          <input required maxLength={3} value={prefix} onChange={(e) => setPrefix(e.target.value.replace(/\s/g, ""))} placeholder="!" />
        </label>
        <button className="primary full">إضافة البوت</button>
      </form>
    </Modal>
  );
}

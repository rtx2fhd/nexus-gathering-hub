import { tr } from "@/nexus/lib/i18n";
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Activity, Ban, Check, MessageCircle, MoreHorizontal, Phone, User, UserMinus, Video, X } from "lucide-react";
import { useCall } from "../call/CallProvider";
import { acceptFriend, blockUser, removeFriendship, unblockUser } from "../lib/actions";
import type { FriendData, Profile } from "../lib/data";
import { arError, isOnline } from "../lib/rules";
import { Avatar, useNotify } from "../lib/ui";
import { ExploreTab } from "./ExploreTab";
import { GroupsTab } from "./GroupsTab";
import { ModerationTab } from "./ModerationTab";
export type FriendsSub = "all" | "requests" | "blocked";

type Props = {
  me: string;
  data: FriendData;
  blocked: Profile[];
  search: string;
  now: number;
  sub: FriendsSub;
  setSub: (s: FriendsSub) => void;
  onMessage: (p: Profile) => void;
  onProfile: (id: string) => void;
};

export function FriendsView({ me, data, blocked, search, now, sub, setSub, onMessage, onProfile }: Props) {
  const call = useCall();
  const notify = useNotify();
  const qc = useQueryClient();
  const [menu, setMenu] = useState<string | null>(null);
  const q = search.trim().toLowerCase();
  const friends = data.friends.filter(
    (f) => !q || f.profile.display_name.toLowerCase().includes(q) || f.profile.username.includes(q),
  );
  const onlineCount = data.friends.filter((f) => isOnline(f.profile.last_seen_at, now)).length;

  async function run(fn: () => Promise<void>, ok: string) {
    try {
      await fn();
      notify(ok);
    } catch (e) {
      notify(arError(e));
    }
    setMenu(null);
    await Promise.all([
      qc.invalidateQueries({ queryKey: ["friends"] }),
      qc.invalidateQueries({ queryKey: ["blocked"] }),
    ]);
  }

  return (
    <section className="content">
      <div className="hero-row">
        <div>
          <p className="eyebrow">COMMUNITY / CONNECTIONS</p>
          <h1>
            {tr("أصدقاؤك")}<span className="accent">.</span>
          </h1>
          <p className="muted">{tr("كل لحظاتكم ومحادثاتكم في مكان واحد.")}</p>
        </div>
        <div className="online-pill">
          <i /> {onlineCount} {tr("متصل الآن")}
        </div>
      </div>
      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={sub === "all"} className={"tab" + (sub === "all" ? " active" : "")} onClick={() => setSub("all")}>
          {tr("الكل")} <span>{data.friends.length}</span>
        </button>
        <button role="tab" aria-selected={sub === "requests"} className={"tab" + (sub === "requests" ? " active" : "")} onClick={() => setSub("requests")}>
          {tr("طلبات الصداقة")} <span>{data.incoming.length}</span>
        </button>
        <button role="tab" aria-selected={sub === "blocked"} className={"tab" + (sub === "blocked" ? " active" : "")} onClick={() => setSub("blocked")}>
          {tr("المحظورون")} <span>{blocked.length}</span>
        </button>
        <ExploreTab />
        <GroupsTab />
        <ModerationTab />
      </div>

      {sub === "all" && (
        <>
          <div className="friend-list">
            {friends.map((f) => {
              const online = isOnline(f.profile.last_seen_at, now);
              return (
                <div className="friend-row" key={f.friendshipId} data-testid="friend-row">
                  <button style={{ background: "none", padding: 0 }} aria-label={tr("ملف ") + f.profile.display_name} onClick={() => onProfile(f.profile.id)}>
                    <Avatar profile={f.profile} online={online} />
                  </button>
                  <div className="friend-info">
                    <b>{f.profile.display_name}</b>
                    <small>@{f.profile.username}</small>
                  </div>
                  <span className={"status" + (online ? " online" : "")}>{online ? tr("متصل") : tr("غير متصل")}</span>
                  <div className="friend-actions">
                    <button className="icon-btn" title={tr("رسالة")} aria-label={tr("رسالة")} onClick={() => onMessage(f.profile)}>
                      <MessageCircle size={17} />
                    </button>
                    <button className="call-btn" title={tr("اتصال صوتي")} aria-label={tr("اتصال صوتي")} onClick={() => call.startDm(f.profile, false)}>
                      <Phone size={16} />
                    </button>
                    <button className="icon-btn" title={tr("اتصال فيديو")} aria-label={tr("اتصال فيديو")} onClick={() => call.startDm(f.profile, true)}>
                      <Video size={17} />
                    </button>
                    <button
                      className="icon-btn"
                      aria-label={tr("خيارات الصديق")}
                      aria-expanded={menu === f.friendshipId}
                      onClick={() => setMenu(menu === f.friendshipId ? null : f.friendshipId)}
                    >
                      <MoreHorizontal size={18} />
                    </button>
                    {menu === f.friendshipId && (
                      <div className="pop" role="menu">
                        <button role="menuitem" onClick={() => { setMenu(null); onProfile(f.profile.id); }}>
                          <User size={15} /> {tr("عرض الملف الشخصي")}
                        </button>
                        <button role="menuitem" onClick={() => run(() => removeFriendship(f.friendshipId), tr("تم حذف الصديق"))}>
                          <UserMinus size={15} /> {tr("حذف الصديق")}
                        </button>
                        <button role="menuitem" className="danger" onClick={() => run(() => blockUser(me, f.profile.id), tr("تم حظر المستخدم"))}>
                          <Ban size={15} /> {tr("حظر")}
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          {friends.length === 0 && (
            <div className="empty-block">
              <b>{q ? tr("لا نتائج مطابقة") : tr("لا أصدقاء بعد")}</b>
              <span>{q ? tr("جرّب اسمًا آخر.") : tr("اضغط «إضافة صديق» واكتب اسم المستخدم لإرسال طلب.")}</span>
            </div>
          )}
          <div className="empty-note">
            <Activity size={17} /> {tr("تظهر النقطة الخضراء بجانب أصدقائك المتصلين الآن.")}
          </div>
        </>
      )}

      {sub === "requests" && (
        <>
          <div className="section-title">{tr("طلبات واردة")}</div>
          <div className="friend-list">
            {data.incoming.map((f) => (
              <div className="friend-row" key={f.friendshipId} data-testid="request-row">
                <Avatar profile={f.profile} />
                <div className="friend-info">
                  <b>{f.profile.display_name}</b>
                  <small>@{f.profile.username}</small>
                </div>
                <div className="row-actions">
                  <button className="call-btn" aria-label={tr("قبول")} onClick={() => run(() => acceptFriend(f.friendshipId), tr("تم قبول الطلب"))}>
                    <Check size={16} />
                  </button>
                  <button className="icon-btn" aria-label={tr("رفض")} onClick={() => run(() => removeFriendship(f.friendshipId), tr("تم رفض الطلب"))}>
                    <X size={17} />
                  </button>
                </div>
              </div>
            ))}
            {data.incoming.length === 0 && <div className="empty-note">{tr("لا توجد طلبات واردة.")}</div>}
          </div>
          <div className="section-title">{tr("طلبات أرسلتها")}</div>
          <div className="friend-list">
            {data.outgoing.map((f) => (
              <div className="friend-row" key={f.friendshipId}>
                <Avatar profile={f.profile} />
                <div className="friend-info">
                  <b>{f.profile.display_name}</b>
                  <small>@{f.profile.username} {tr("· بانتظار القبول")}</small>
                </div>
                <div className="row-actions">
                  <button className="outline-btn" onClick={() => run(() => removeFriendship(f.friendshipId), tr("تم إلغاء الطلب"))}>
                    {tr("إلغاء الطلب")}
                  </button>
                </div>
              </div>
            ))}
            {data.outgoing.length === 0 && <div className="empty-note">{tr("لم ترسل طلبات معلّقة.")}</div>}
          </div>
        </>
      )}

      {sub === "blocked" && (
        <div className="friend-list">
          {blocked.map((p) => (
            <div className="friend-row" key={p.id} data-testid="blocked-row">
              <Avatar profile={p} />
              <div className="friend-info">
                <b>{p.display_name}</b>
                <small>@{p.username}</small>
              </div>
              <div className="row-actions">
                <button className="outline-btn" onClick={() => run(() => unblockUser(me, p.id), tr("تم إلغاء الحظر"))}>
                  {tr("إلغاء الحظر")}
                </button>
              </div>
            </div>
          ))}
          {blocked.length === 0 && <div className="empty-note">{tr("لم تحظر أي مستخدم.")}</div>}
        </div>
      )}
    </section>
  );
}

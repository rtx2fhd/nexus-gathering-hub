import { StudioMark } from "@/nexus/lib/StudioMark";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import {
  Bell,
  Bot as BotIcon,
  ChevronDown,
  Compass,
  LogOut,
  Menu,
  MessageCircle,
  Phone,
  Plus,
  Search,
  Settings,
  Shield,
  UserPlus,
  Users,
  Video,
  Volume2,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { CallProvider, useCall } from "./call/CallProvider";
import { forgetAccount, listAccounts } from "./lib/accounts";
import { sendFriendRequest } from "./lib/actions";
import {
  fetchBlocked,
  fetchBots,
  fetchChannels,
  fetchFriends,
  fetchMembers,
  fetchProfile,
  fetchRoomCounts,
  fetchServers,
  type Bot,
  type Channel,
  type FriendData,
  type Profile,
} from "./lib/data";
import { arError, canManageServer, channelRoom, isOnline } from "./lib/rules";
import { Avatar, Modal, ToastProvider, useNotify } from "./lib/ui";
import { ChatView } from "./views/ChatView";
import { FriendsView, type FriendsSub } from "./views/FriendsView";
import { ProfileModal, UserProfileModal } from "./views/ProfileModals";
import { AddChannelModal, BotsView, ChannelsView, HashIcon, MembersView, NoServer } from "./views/ServerViews";

type Tab = "friends" | "messages" | "channels" | "bots" | "members";
type Dialog = null | "createServer" | "joinServer" | "addFriend" | { addChannel: "text" | "voice" };
const EMPTY_FRIENDS: FriendData = { friends: [], incoming: [], outgoing: [] };
const SERVER_COLORS = ["#8b7cff", "#30c9a4", "#ff9d68", "#5aa9ff", "#e56fb0"];

export function NexusApp({ me, email }: { me: string; email: string }) {
  return (
    <ToastProvider>
      <CallProvider me={me}>
        <Shell me={me} email={email} />
      </CallProvider>
    </ToastProvider>
  );
}

function Shell({ me, email }: { me: string; email: string }) {
  const notify = useNotify();
  const qc = useQueryClient();
  const call = useCall();
  const navigate = useNavigate();
  const [tab, setTab] = useState<Tab>("friends");
  const [friendsSub, setFriendsSub] = useState<FriendsSub>("all");
  const [activeServer, setActiveServer] = useState<string | null>(null);
  const [dmFriend, setDmFriend] = useState<Profile | null>(null);
  const [channel, setChannel] = useState<Channel | null>(null);
  const [search, setSearch] = useState("");
  const [dialog, setDialog] = useState<Dialog>(null);
  const [showProfile, setShowProfile] = useState(false);
  const [viewUser, setViewUser] = useState<string | null>(null);
  const [drawer, setDrawer] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  const { data: profile } = useQuery({ queryKey: ["profile", me], queryFn: () => fetchProfile(me) });
  const { data: friends = EMPTY_FRIENDS } = useQuery({
    queryKey: ["friends", me],
    queryFn: () => fetchFriends(me),
    refetchInterval: 60_000,
  });
  const { data: blocked = [] } = useQuery({ queryKey: ["blocked", me], queryFn: () => fetchBlocked(me) });
  const { data: servers = [] } = useQuery({ queryKey: ["servers", me], queryFn: fetchServers });
  const server = servers.find((s) => s.id === activeServer) ?? null;
  const serverId = server?.id ?? null;
  const { data: channels = [] } = useQuery({
    queryKey: ["channels", serverId],
    queryFn: () => fetchChannels(serverId as string),
    enabled: !!serverId,
  });
  const { data: members = [] } = useQuery({
    queryKey: ["members", serverId],
    queryFn: () => fetchMembers(serverId as string),
    enabled: !!serverId,
  });
  const { data: bots = [] } = useQuery({
    queryKey: ["bots", serverId],
    queryFn: () => fetchBots(serverId as string),
    enabled: !!serverId,
  });
  const voiceRooms = useMemo(() => channels.filter((c) => c.kind === "voice").map((c) => channelRoom(c.id)), [channels]);
  const { data: counts = {} } = useQuery({
    queryKey: ["room-counts", voiceRooms],
    queryFn: () => fetchRoomCounts(voiceRooms),
    enabled: voiceRooms.length > 0,
    refetchInterval: 30_000,
  });

  const myRole = members.find((m) => m.user_id === me)?.role ?? null;
  const manage = canManageServer(myRole);
  const people = useMemo(() => {
    const map = new Map<string, Profile>();
    if (profile) map.set(profile.id, profile);
    friends.friends.forEach((f) => map.set(f.profile.id, f.profile));
    members.forEach((m) => m.profile && map.set(m.profile.id, m.profile));
    return map;
  }, [profile, friends, members]);
  const botMap = useMemo(() => new Map<string, Bot>(bots.map((b) => [b.id, b])), [bots]);

  // Live updates for everything outside the open chat, plus the "online now" heartbeat.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const pending = new Set<string>();
    const bump = (key: string) => {
      pending.add(key);
      if (timer) return;
      timer = setTimeout(() => {
        timer = null;
        pending.forEach((k) => void qc.invalidateQueries({ queryKey: [k] }));
        pending.clear();
      }, 250);
    };
    const live = supabase
      .channel(`nexus-live-${me}-${Math.random().toString(36).slice(2)}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "friendships" }, () => bump("friends"))
      .on("postgres_changes", { event: "*", schema: "public", table: "server_members" }, () => {
        bump("servers");
        bump("members");
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "channels" }, () => bump("channels"))
      .on("postgres_changes", { event: "*", schema: "public", table: "call_participants" }, () => bump("room-counts"))
      .subscribe();
    const beat = () => {
      setNow(Date.now());
      // Supabase requests only run once awaited or chained.
      void supabase.rpc("touch_presence").then();
    };
    beat();
    const interval = setInterval(beat, 60_000);
    return () => {
      if (timer) clearTimeout(timer);
      clearInterval(interval);
      void supabase.removeChannel(live);
    };
  }, [me, qc]);

  // Leave views that stopped existing (kicked from a server, deleted channel, removed friend).
  useEffect(() => {
    if (activeServer && servers.length > 0 && !server) setActiveServer(null);
  }, [activeServer, servers, server]);
  useEffect(() => {
    if (channel && channels.length > 0 && !channels.some((c) => c.id === channel.id)) setChannel(null);
  }, [channel, channels]);

  const go = (next: Tab) => {
    setTab(next);
    setDrawer(false);
  };
  const openHome = () => {
    setActiveServer(null);
    setChannel(null);
    go("friends");
  };
  const openServer = (id: string) => {
    setActiveServer(id);
    setChannel(null);
    go("channels");
  };
  const openDm = (p: Profile) => {
    setDmFriend(p);
    go("messages");
  };
  const openChannel = (c: Channel) => {
    if (c.kind === "voice") {
      call.joinChannel(c);
      setDrawer(false);
      return;
    }
    setChannel(c);
    go("channels");
  };

  async function signOut() {
    await qc.cancelQueries();
    qc.clear();
    await supabase.auth.signOut();
    forgetAccount(me);
    const next = listAccounts()[0];
    if (next) {
      const { error } = await supabase.auth.setSession({ access_token: next.access_token, refresh_token: next.refresh_token });
      if (!error) {
        await navigate({ to: "/app", replace: true });
        return;
      }
      forgetAccount(next.id);
    }
    await navigate({ to: "/auth", replace: true });
  }

  const currentName = profile?.display_name || email.split("@")[0] || "عضو";
  const dm = dmFriend ? (friends.friends.find((f) => f.profile.id === dmFriend.id)?.profile ?? null) : null;
  const crumb =
    tab === "friends" ? "الأصدقاء" : tab === "messages" ? "الرسائل" : tab === "channels" ? "القنوات" : tab === "bots" ? "البوتات" : "الأعضاء";
  const noServer = (what: string) => (
    <section className="content">
      <NoServer what={what} onCreate={() => setDialog("createServer")} onJoin={() => setDialog("joinServer")} />
    </section>
  );

  return (
    <div className={"app" + (call.room ? " in-call" : "")}>
      <div className="ambient a1" />
      <div className="ambient a2" />
      <div className={"drawer-back" + (drawer ? " open" : "")} onClick={() => setDrawer(false)} />
      <div className={"nav-drawer" + (drawer ? " open" : "")}>
        <aside className="servers" aria-label="السيرفرات">
          <button className="server-logo" title="الرئيسية" aria-label="الرئيسية" onClick={openHome}>
            N
          </button>
          <div className="server-line" />
          {servers.map((s, i) => (
            <button
              key={s.id}
              className={"server-icon" + (activeServer === s.id ? " active" : "")}
              style={{ "--server": s.color || SERVER_COLORS[i % SERVER_COLORS.length] } as React.CSSProperties}
              title={s.name}
              aria-label={"سيرفر " + s.name}
              onClick={() => openServer(s.id)}
            >
              {s.name.slice(0, 2)}
            </button>
          ))}
          <button className="server-add" title="إنشاء سيرفر" aria-label="إنشاء سيرفر" onClick={() => setDialog("createServer")}>
            <Plus />
          </button>
          <button className="server-add explore" title="الانضمام برمز دعوة" aria-label="الانضمام برمز دعوة" onClick={() => setDialog("joinServer")}>
            <Compass />
          </button>
        </aside>
        <aside className="sidebar glass">
          <div className="side-head">
            <div className="brand">
              <div className="brand-mark">N</div>
              <span>NEXUS</span>
            </div>
            <button className="icon-btn" aria-label="إغلاق القائمة" onClick={() => setDrawer(false)}>
              <Menu />
            </button>
          </div>
          <div className="workspace">
            <div className="workspace-name">
              {server?.name || "NEXUS"} <ChevronDown size={15} style={{ display: "inline" }} />
            </div>
            <span className="live-dot" /> <small>مساحتك متصلة</small>
          </div>
          <div className="search">
            <Search size={16} />
            <input
              placeholder="ابحث عن صديق"
              aria-label="ابحث عن صديق"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setFriendsSub("all");
                setTab("friends");
              }}
            />
          </div>
          <div className="nav-label">القائمة</div>
          <button className={"nav-item" + (tab === "friends" ? " selected" : "")} onClick={() => go("friends")}>
            <Users /> الأصدقاء <span className="nav-count">{friends.friends.length}</span>
          </button>
          <button className={"nav-item" + (tab === "messages" ? " selected" : "")} onClick={() => go("messages")}>
            <MessageCircle /> الرسائل
          </button>
          <button className={"nav-item" + (tab === "channels" ? " selected" : "")} onClick={() => { setChannel(null); go("channels"); }}>
            <HashIcon /> القنوات
          </button>
          <button className={"nav-item" + (tab === "bots" ? " selected" : "")} onClick={() => go("bots")}>
            <BotIcon /> البوتات
          </button>
          <button className={"nav-item" + (tab === "members" ? " selected" : "")} onClick={() => go("members")}>
            <Shield /> الأعضاء والصلاحيات
          </button>

          {server && (
            <>
              <div className="nav-label spaced">
                القنوات النصية
                {manage && (
                  <button aria-label="إضافة قناة نصية" onClick={() => setDialog({ addChannel: "text" })}>
                    <Plus size={15} />
                  </button>
                )}
              </div>
              <div className="room-list">
                {channels.filter((c) => c.kind === "text").map((c) => (
                  <button className={"room" + (tab === "channels" && channel?.id === c.id ? " active" : "")} key={c.id} onClick={() => openChannel(c)}>
                    <HashIcon />
                    {c.name}
                  </button>
                ))}
              </div>
            </>
          )}
          <div className="nav-label spaced">
            القنوات الصوتية
            <button
              aria-label="إضافة قناة صوتية"
              onClick={() => {
                if (!server) notify("افتح سيرفرًا أولًا لإضافة قناة صوتية.");
                else if (!manage) notify("إضافة القنوات متاحة للمالك والمشرفين فقط.");
                else setDialog({ addChannel: "voice" });
              }}
            >
              <Plus size={15} />
            </button>
          </div>
          <div className="room-list">
            {channels.filter((c) => c.kind === "voice").map((c) => {
              const n = counts[channelRoom(c.id)] ?? 0;
              return (
                <button className={"room" + (call.room === channelRoom(c.id) ? " active" : "")} key={c.id} onClick={() => openChannel(c)}>
                  <Volume2 size={16} />
                  {c.name}
                  <span className="room-users">{n > 0 ? n : ""}</span>
                </button>
              );
            })}
            {!server && <div className="hint" style={{ padding: "4px 12px" }}>افتح سيرفرًا لعرض قنواته الصوتية.</div>}
          </div>

          <div className="side-bottom">
            <div className="studio-row">
              <StudioMark />
            </div>
            <div className="user-card">
              <Avatar profile={profile ?? null} name={currentName} />
              <div className="user-meta">
                <b>{currentName}</b>
                <small>@{profile?.username || "member"}</small>
              </div>
              <button className="icon-btn" aria-label="الملف الشخصي والإعدادات" onClick={() => setShowProfile(true)}>
                <Settings size={17} />
              </button>
              <button className="icon-btn" aria-label="تسجيل الخروج" onClick={() => void signOut()}>
                <LogOut size={17} />
              </button>
            </div>
          </div>
        </aside>
      </div>

      <main className="main">
        <header className="topbar">
          <div className="crumb">
            <button className="icon-btn menu-btn" aria-label="فتح القائمة" onClick={() => setDrawer(true)}>
              <Menu />
            </button>
            <span>{crumb}</span>
            <span className="slash">/</span>
            <small>{tab === "friends" ? "مساحتك الاجتماعية" : (server?.name ?? "NEXUS COMMUNITY")}</small>
          </div>
          <div className="top-actions">
            <button
              className="icon-btn bell"
              aria-label={`طلبات الصداقة (${friends.incoming.length})`}
              onClick={() => {
                setFriendsSub("requests");
                go("friends");
                if (!friends.incoming.length) notify("لا توجد إشعارات جديدة");
              }}
            >
              <Bell size={18} />
              {friends.incoming.length > 0 && <i>{friends.incoming.length}</i>}
            </button>
            <button className="outline-btn" onClick={() => setDialog("addFriend")}>
              <UserPlus size={16} /> إضافة صديق
            </button>
          </div>
        </header>

        {tab === "friends" && (
          <FriendsView
            me={me}
            data={friends}
            blocked={blocked}
            search={search}
            now={now}
            sub={friendsSub}
            setSub={setFriendsSub}
            onMessage={openDm}
            onProfile={setViewUser}
          />
        )}

        {tab === "messages" &&
          (dm ? (
            <ChatView
              key={dm.id}
              me={me}
              target={{ kind: "dm", other: dm.id }}
              title={dm.display_name}
              subtitle={isOnline(dm.last_seen_at, now) ? "متصل الآن" : "المراسلة المباشرة"}
              headAvatar={<Avatar profile={dm} />}
              people={people}
              bots={botMap}
              canModerate={false}
              canSend
              onBack={() => setDmFriend(null)}
              actions={
                <>
                  <button className="icon-btn" aria-label="اتصال صوتي" onClick={() => call.startDm(dm, false)}>
                    <Phone />
                  </button>
                  <button className="icon-btn" aria-label="اتصال فيديو" onClick={() => call.startDm(dm, true)}>
                    <Video />
                  </button>
                </>
              }
            />
          ) : (
            <section className="content">
              <p className="eyebrow">DIRECT / MESSAGES</p>
              <h1>
                الرسائل<span className="accent">.</span>
              </h1>
              <p className="muted">اختر صديقًا لبدء المحادثة. الرسائل الخاصة متاحة بين الأصدقاء.</p>
              <div className="friend-list">
                {friends.friends.map((f) => (
                  <button className="friend-row" style={{ width: "100%", background: "none", textAlign: "right" }} key={f.friendshipId} onClick={() => openDm(f.profile)}>
                    <Avatar profile={f.profile} online={isOnline(f.profile.last_seen_at, now)} />
                    <div className="friend-info">
                      <b>{f.profile.display_name}</b>
                      <small>@{f.profile.username}</small>
                    </div>
                    <span className="row-actions">
                      <MessageCircle size={17} />
                    </span>
                  </button>
                ))}
              </div>
              {friends.friends.length === 0 && (
                <div className="empty-block">
                  <MessageCircle size={32} />
                  <b>لا محادثات بعد</b>
                  <span>أضف صديقًا أولًا ثم ابدأ المراسلة.</span>
                </div>
              )}
            </section>
          ))}

        {tab === "channels" &&
          (!server ? (
            noServer("القنوات")
          ) : channel ? (
            <ChatView
              key={channel.id}
              me={me}
              target={{ kind: "channel", channelId: channel.id }}
              title={"# " + channel.name}
              subtitle={server.name}
              headAvatar={
                <div className="channel-symbol">
                  <HashIcon />
                </div>
              }
              people={people}
              bots={botMap}
              canModerate={(myRole ?? "member") !== "member"}
              canSend
              onBack={() => setChannel(null)}
            />
          ) : (
            <ChannelsView
              server={server}
              channels={channels}
              counts={counts}
              myRole={myRole}
              activeRoom={call.room}
              onOpen={openChannel}
              onJoin={openChannel}
              onAdd={(kind) => setDialog({ addChannel: kind })}
            />
          ))}

        {tab === "bots" && (server ? <BotsView me={me} server={server} bots={bots} channels={channels} myRole={myRole} /> : noServer("البوتات"))}
        {tab === "members" &&
          (server ? (
            <MembersView key={server.id} me={me} server={server} members={members} myRole={myRole} onGone={openHome} onProfile={setViewUser} />
          ) : (
            noServer("الأعضاء والصلاحيات")
          ))}
      </main>

      {dialog === "createServer" && (
        <NameDialog
          title="إنشاء سيرفر"
          label="اسم السيرفر"
          placeholder="مثال: فريق الألعاب"
          action="إنشاء"
          maxLength={50}
          onClose={() => setDialog(null)}
          onSubmit={async (name) => {
            const color = SERVER_COLORS[servers.length % SERVER_COLORS.length] ?? "#8b7cff";
            const { data, error } = await supabase.from("servers").insert({ name, owner_id: me, color }).select("id").single();
            if (error) throw error;
            await qc.invalidateQueries({ queryKey: ["servers"] });
            notify("تم إنشاء السيرفر");
            openServer(data.id);
          }}
        />
      )}
      {dialog === "joinServer" && (
        <NameDialog
          title="الانضمام إلى سيرفر"
          label="رمز الدعوة"
          placeholder="مثال: 3fa85f6457"
          action="انضمام"
          maxLength={20}
          ltr
          onClose={() => setDialog(null)}
          onSubmit={async (code) => {
            const { data, error } = await supabase.rpc("join_server", { _code: code });
            if (error) throw error;
            await qc.invalidateQueries({ queryKey: ["servers"] });
            notify("انضممت إلى السيرفر");
            openServer(data);
          }}
        />
      )}
      {dialog === "addFriend" && (
        <NameDialog
          title="إضافة صديق"
          label="اسم المستخدم"
          placeholder="username"
          action="إرسال طلب الصداقة"
          maxLength={25}
          ltr
          onClose={() => setDialog(null)}
          onSubmit={async (username) => {
            await sendFriendRequest(me, username);
            await qc.invalidateQueries({ queryKey: ["friends"] });
            notify("تم إرسال طلب الصداقة");
          }}
        />
      )}
      {dialog && typeof dialog === "object" && server && (
        <AddChannelModal serverId={server.id} kind={dialog.addChannel} count={channels.length} onClose={() => setDialog(null)} />
      )}
      {showProfile && profile && <ProfileModal me={me} email={email} profile={profile} onClose={() => setShowProfile(false)} />}
      {viewUser && (
        <UserProfileModal me={me} userId={viewUser} friends={friends} blockedIds={blocked.map((b) => b.id)} onClose={() => setViewUser(null)} />
      )}
    </div>
  );
}

function NameDialog({
  title,
  label,
  placeholder,
  action,
  maxLength,
  ltr,
  onClose,
  onSubmit,
}: {
  title: string;
  label: string;
  placeholder: string;
  action: string;
  maxLength: number;
  ltr?: boolean;
  onClose: () => void;
  onSubmit: (value: string) => Promise<void>;
}) {
  const [value, setValue] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!value.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      await onSubmit(value.trim());
      onClose();
    } catch (err) {
      setError(arError(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal onClose={onClose} label={title}>
      <h2>{title}</h2>
      <form onSubmit={submit}>
        <label>
          {label}
          <input className={ltr ? "" : "rtl"} autoFocus required maxLength={maxLength} value={value} onChange={(e) => setValue(e.target.value)} placeholder={placeholder} autoCapitalize="none" />
        </label>
        {error && <div className="error">{error}</div>}
        <button className="primary full" disabled={busy} style={{ marginTop: 8 }}>
          {action}
        </button>
      </form>
    </Modal>
  );
}

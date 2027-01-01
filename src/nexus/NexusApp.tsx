import { tr } from "@/nexus/lib/i18n";
import { StudioMark } from "@/nexus/lib/StudioMark";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import {
  Bell,
  Bot as BotIcon,
  ChevronDown,
  Compass,
  Crown,
  LogOut,
  Menu,
  MessageCircle,
  Palette,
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
import { takePendingInvite } from "./lib/invites";
import { usePrefs } from "./lib/prefs";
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
import { InviteModal, SettingsModal } from "./views/Extras";
import { PremiumPreviewModal } from "./views/PremiumModal"; 
import { FriendsView, type FriendsSub } from "./views/FriendsView";
import { ProfileModal, UserProfileModal } from "./views/ProfileModals";
import { AddChannelModal, BotsView, ChannelsView, HashIcon, MembersView, NoServer } from "./views/ServerViews";
import { readPremiumState } from "./lib/premium";

type Tab = "friends" | "messages" | "channels" | "bots" | "members";
type Dialog = null | "createServer" | "joinServer" | "addFriend" | { addChannel: "text" | "voice" };
const EMPTY_FRIENDS: FriendData = { friends: [], incoming: [], outgoing: [] };
const SERVER_COLORS = ["#8b7cff", "#30c9a4", "#ff9d68", "#5aa9ff", "#e56fb0"];

export function NexusApp({ me, email }: { me: string; email: string }) {
  usePrefs(); // re-render every screen when the language or theme changes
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
  const [inviteFor, setInviteFor] = useState<string | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [showPremium, setShowPremium] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  const { data: profile } = useQuery({ queryKey: ["profile", me], queryFn: () => fetchProfile(me) });
  const { data: friends = EMPTY_FRIENDS } = useQuery({
    queryKey: ["friends", me],
    queryFn: () => fetchFriends(me),
    refetchInterval: 60_000,
  });
  const { data: blocked = [] } = useQuery({ queryKey: ["blocked", me], queryFn: () => fetchBlocked(me) });
  const { data: servers = [] } = useQuery({ queryKey: ["servers", me], queryFn: fetchServers });
  const premiumState = readPremiumState(me);
  const isPremium = premiumState !== null;
  const ownedServerCount = servers.filter((item) => item.owner_id === me).length;
  const serverLimit = isPremium ? 15 : 3;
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

  async function joinByCode(code: string) {
    const { data, error } = await supabase.rpc("join_server", { _code: code });
    if (error) throw error;
    await qc.invalidateQueries({ queryKey: ["servers"] });
    notify(tr("انضممت إلى السيرفر"));
    openServer(data);
  }
  const joinInvite = (code: string) => void joinByCode(code).catch((e: unknown) => notify(arError(e)));
  // An invite link opened before the app (or before signing in) is used once the app is open.
  useEffect(() => {
    const code = takePendingInvite();
    if (code) joinInvite(code);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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

  const currentName = profile?.display_name || email.split("@")[0] || tr("عضو");
  const dm = dmFriend ? (friends.friends.find((f) => f.profile.id === dmFriend.id)?.profile ?? null) : null;
  const crumb =
    tab === "friends" ? tr("الأصدقاء") : tab === "messages" ? tr("الرسائل") : tab === "channels" ? tr("القنوات") : tab === "bots" ? tr("البوتات") : tr("الأعضاء");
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
        <aside className="servers" aria-label={tr("السيرفرات")}>
          <button className="server-logo" title={tr("الرئيسية")} aria-label={tr("الرئيسية")} onClick={openHome}>
            N
          </button>
          <div className="server-line" />
          {servers.map((s, i) => (
            <button
              key={s.id}
              className={"server-icon" + (activeServer === s.id ? " active" : "")}
              style={{ "--server": s.color || SERVER_COLORS[i % SERVER_COLORS.length] } as React.CSSProperties}
              title={s.name}
              aria-label={tr("سيرفر ") + s.name}
              onClick={() => openServer(s.id)}
            >
              {s.name.slice(0, 2)}
            </button>
          ))}
          <button className="server-add" title={tr("إنشاء سيرفر")} aria-label={tr("إنشاء سيرفر")} onClick={() => setDialog("createServer")}>
            <Plus />
          </button>
          <button className="server-add explore" title={tr("الانضمام برمز دعوة")} aria-label={tr("الانضمام برمز دعوة")} onClick={() => setDialog("joinServer")}>
            <Compass />
          </button>
        </aside>
        <aside className="sidebar glass">
          <div className="side-head">
            <div className="brand">
              <div className="brand-mark">N</div>
              <span>NEXUS</span>
            </div>
            <button className="icon-btn" aria-label={tr("إغلاق القائمة")} onClick={() => setDrawer(false)}>
              <Menu />
            </button>
          </div>
          <div className="workspace">
            <div className="workspace-name">
              {server?.name || "NEXUS"} <ChevronDown size={15} style={{ display: "inline" }} />
            </div>
            <span className="live-dot" /> <small>{tr("مساحتك متصلة")}</small>
          </div>
          <div className="search">
            <Search size={16} />
            <input
              placeholder={tr("ابحث عن صديق")}
              aria-label={tr("ابحث عن صديق")}
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setFriendsSub("all");
                setTab("friends");
              }}
            />
          </div>
          <div className="nav-label">{tr("القائمة")}</div>
          <button className={"nav-item" + (tab === "friends" ? " selected" : "")} onClick={() => go("friends")}>
            <Users /> {tr("الأصدقاء")} <span className="nav-count">{friends.friends.length}</span>
          </button>
          <button className={"nav-item" + (tab === "messages" ? " selected" : "")} onClick={() => go("messages")}>
            <MessageCircle /> {tr("الرسائل")}
          </button>
          <button className={"nav-item" + (tab === "channels" ? " selected" : "")} onClick={() => { setChannel(null); go("channels"); }}>
            <HashIcon /> {tr("القنوات")}
          </button>
          <button className={"nav-item" + (tab === "bots" ? " selected" : "")} onClick={() => go("bots")}>
            <BotIcon /> {tr("البوتات")}
          </button>
          <button className={"nav-item" + (tab === "members" ? " selected" : "")} onClick={() => go("members")}>
            <Shield /> {tr("الأعضاء والصلاحيات")}
          </button>
          <button className="nav-item" onClick={() => { setShowSettings(true); setDrawer(false); }}>
            <Palette /> {tr("اللغة والمظهر")}
          </button>

          {server && (
            <>
              <div className="nav-label spaced">
                {tr("القنوات النصية")}
                {manage && (
                  <button aria-label={tr("إضافة قناة نصية")} onClick={() => setDialog({ addChannel: "text" })}>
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
            {tr("القنوات الصوتية")}
            <button
              aria-label={tr("إضافة قناة صوتية")}
              onClick={() => {
                if (!server) notify(tr("افتح سيرفرًا أولًا لإضافة قناة صوتية."));
                else if (!manage) notify(tr("إضافة القنوات متاحة للمالك والمشرفين فقط."));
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
            {!server && <div className="hint" style={{ padding: "4px 12px" }}>{tr("افتح سيرفرًا لعرض قنواته الصوتية.")}</div>}
          </div>

          <div className="side-bottom">
            <div className="studio-row">
              <StudioMark />
            </div>
            <div className="user-card">
              <Avatar profile={profile ?? null} name={currentName} />
              <div className="user-meta">
                <b>{currentName}{isPremium && <Crown className="premium-crown-mini" size={12} aria-label={tr("بريميوم")} />}</b>
                <small>@{profile?.username || "member"}</small>
              </div>
              <button className="icon-btn" aria-label={tr("الملف الشخصي والإعدادات")} onClick={() => setShowProfile(true)}>
                <Settings size={17} />
              </button>
              <button className="icon-btn" aria-label={tr("تسجيل الخروج")} onClick={() => void signOut()}>
                <LogOut size={17} />
              </button>
            </div>
          </div>
        </aside>
      </div>

      <main className="main">
        <header className="topbar">
          <div className="crumb">
            <button className="icon-btn menu-btn" aria-label={tr("فتح القائمة")} onClick={() => setDrawer(true)}>
              <Menu />
            </button>
            <span>{crumb}</span>
            <span className="slash">/</span>
            <small>{tab === "friends" ? tr("مساحتك الاجتماعية") : (server?.name ?? "NEXUS COMMUNITY")}</small>
          </div>
          <div className="top-actions">
            <button className="premium-entry" onClick={() => setShowPremium(true)}>
              <Crown size={16} /> {tr("بريميوم")}
            </button>
            <button
              className="icon-btn bell"
              aria-label={tr("طلبات الصداقة ({n})", { n: friends.incoming.length })}
              onClick={() => {
                setFriendsSub("requests");
                go("friends");
                if (!friends.incoming.length) notify(tr("لا توجد إشعارات جديدة"));
              }}
            >
              <Bell size={18} />
              {friends.incoming.length > 0 && <i>{friends.incoming.length}</i>}
            </button>
            <button className="outline-btn" onClick={() => setDialog("addFriend")}>
              <UserPlus size={16} /> {tr("إضافة صديق")}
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
              subtitle={isOnline(dm.last_seen_at, now) ? tr("متصل الآن") : tr("المراسلة المباشرة")}
              headAvatar={<Avatar profile={dm} />}
              people={people}
              bots={botMap}
              canModerate={false}
              canSend
              onInvite={joinInvite}
              onBack={() => setDmFriend(null)}
              actions={
                <>
                  <button className="icon-btn" aria-label={tr("اتصال صوتي")} onClick={() => call.startDm(dm, false)}>
                    <Phone />
                  </button>
                  <button className="icon-btn" aria-label={tr("اتصال فيديو")} onClick={() => call.startDm(dm, true)}>
                    <Video />
                  </button>
                </>
              }
            />
          ) : (
            <section className="content">
              <p className="eyebrow">DIRECT / MESSAGES</p>
              <h1>
                {tr("الرسائل")}<span className="accent">.</span>
              </h1>
              <p className="muted">{tr("اختر صديقًا لبدء المحادثة. الرسائل الخاصة متاحة بين الأصدقاء.")}</p>
              <div className="friend-list">
                {friends.friends.map((f) => (
                  <button className="friend-row" style={{ width: "100%", background: "none", textAlign: "start" }} key={f.friendshipId} onClick={() => openDm(f.profile)}>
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
                  <b>{tr("لا محادثات بعد")}</b>
                  <span>{tr("أضف صديقًا أولًا ثم ابدأ المراسلة.")}</span>
                </div>
              )}
            </section>
          ))}

        {tab === "channels" &&
          (!server ? (
            noServer(tr("القنوات"))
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
              onInvite={() => setInviteFor(server.id)}
            />
          ))}

        {tab === "bots" && (server ? <BotsView me={me} server={server} bots={bots} channels={channels} myRole={myRole} /> : noServer(tr("البوتات")))}
        {tab === "members" &&
          (server ? (
            <MembersView key={server.id} me={me} server={server} members={members} myRole={myRole} onGone={openHome} onProfile={setViewUser} onInvite={() => setInviteFor(server.id)} />
          ) : (
            noServer(tr("الأعضاء والصلاحيات"))
          ))}
      </main>

      {dialog === "createServer" && (
        <NameDialog
          title={tr("إنشاء سيرفر")}
          label={tr("اسم السيرفر")}
          placeholder={tr("مثال: فريق الألعاب")}
          action={tr("إنشاء")}
          maxLength={50}
          allowCustomInvite={isPremium}
          onClose={() => setDialog(null)}
          onSubmit={async (name, inviteCode) => {
            if (ownedServerCount >= serverLimit) {
              throw new Error(isPremium ? tr("وصلت إلى الحد الأقصى 15 سيرفرًا.") : tr("حسابك العادي يسمح بـ 3 سيرفرات فقط."));
            }
            const color = SERVER_COLORS[servers.length % SERVER_COLORS.length] ?? "#8b7cff";
            const { data, error } = await supabase.from("servers").insert({ name, owner_id: me, color, ...(inviteCode ? { invite_code: inviteCode } : {}) }).select("id").single();
            if (error) throw error;
            await qc.invalidateQueries({ queryKey: ["servers"] });
            notify(tr("تم إنشاء السيرفر"));
            openServer(data.id);
            setInviteFor(data.id);
          }}
        />
      )}
      {dialog === "joinServer" && (
        <NameDialog
          title={tr("الانضمام إلى سيرفر")}
          label={tr("رمز الدعوة")}
          placeholder={tr("مثال: 3fa85f6457")}
          action={tr("انضمام")}
          maxLength={20}
          ltr
          onClose={() => setDialog(null)}
          onSubmit={async (code) => {
            await joinByCode(code);
          }}
        />
      )}
      {dialog === "addFriend" && (
        <NameDialog
          title={tr("إضافة صديق")}
          label={tr("اسم المستخدم")}
          placeholder="username"
          action={tr("إرسال طلب الصداقة")}
          maxLength={25}
          ltr
          onClose={() => setDialog(null)}
          onSubmit={async (username) => {
            await sendFriendRequest(me, username);
            await qc.invalidateQueries({ queryKey: ["friends"] });
            notify(tr("تم إرسال طلب الصداقة"));
          }}
        />
      )}
      {dialog && typeof dialog === "object" && server && (
        <AddChannelModal serverId={server.id} kind={dialog.addChannel} count={channels.length} onClose={() => setDialog(null)} />
      )}
      {inviteFor && servers.some((s) => s.id === inviteFor) && (
        <InviteModal me={me} server={servers.find((s) => s.id === inviteFor) as (typeof servers)[number]} friends={friends.friends} onClose={() => setInviteFor(null)} />
      )}
      {showSettings && <SettingsModal onClose={() => setShowSettings(false)} />}
      {showPremium && <PremiumPreviewModal username={profile?.username} userId={me} onClose={() => setShowPremium(false)} />}
      {showProfile && profile && <ProfileModal me={me} email={email} profile={profile} isPremium={isPremium} onClose={() => setShowProfile(false)} />}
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
  allowCustomInvite,
  onClose,
  onSubmit,
}: {
  title: string;
  label: string;
  placeholder: string;
  action: string;
  maxLength: number;
  ltr?: boolean;
  allowCustomInvite?: boolean;
  onClose: () => void;
  onSubmit: (value: string, inviteCode?: string) => Promise<void>;
}) {
  const [value, setValue] = useState("");
  const [inviteCode, setInviteCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!value.trim() || busy) return;
    const normalizedCode = inviteCode.trim().toLowerCase();
    if (allowCustomInvite && normalizedCode && !/^[a-z0-9]{3,4}$/.test(normalizedCode)) {
      setError(tr("رمز الدعوة يجب أن يكون 3 أو 4 أحرف إنجليزية أو أرقام."));
      return;
    }
    setBusy(true);
    setError("");
    try {
      await onSubmit(value.trim(), normalizedCode || undefined);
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
        {allowCustomInvite && (
          <label>
            {tr("رابط دعوة قصير اختياري")}
            <input className="ltr" maxLength={4} value={inviteCode} onChange={(e) => setInviteCode(e.target.value.toLowerCase().replace(/[^a-z0-9]/g, ""))} placeholder={tr("3 أو 4 أحرف")} autoCapitalize="none" />
          </label>
        )}
        {error && <div className="error">{error}</div>}
        <button className="primary full" disabled={busy} style={{ marginTop: 8 }}>
          {action}
        </button>
      </form>
    </Modal>
  );
}

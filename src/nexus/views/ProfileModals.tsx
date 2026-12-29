import { tr } from "@/nexus/lib/i18n";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Ban, ImageUp, LogOut, UserPlus } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { forgetAccount, listAccounts, setAccountName, type SavedAccount } from "../lib/accounts";
import { blockUser, sendFriendRequestTo, unblockUser } from "../lib/actions";
import { fetchProfile, uploadFile, type FriendData, type Profile } from "../lib/data";
import { arError, isValidUsername } from "../lib/rules";
import { Modal, useNotify, useSignedUrl } from "../lib/ui";

function Banner({ path, children }: { path: string | null; children?: React.ReactNode }) {
  const url = useSignedUrl("avatars", path);
  return (
    <div className="profile-banner">
      {url && <img src={url} alt={tr("بانر الملف الشخصي")} />}
      {children}
    </div>
  );
}
function BigAvatar({ path, name }: { path: string | null; name: string }) {
  const url = useSignedUrl("avatars", path);
  return <div className="profile-big-avatar">{url ? <img src={url} alt={name} /> : (name[0] ?? "?").toUpperCase()}</div>;
}

export function ProfileModal({ me, email, profile, onClose }: { me: string; email: string; profile: Profile; onClose: () => void }) {
  const notify = useNotify();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [displayName, setDisplayName] = useState(profile.display_name);
  const [username, setUsername] = useState(profile.username);
  const [bio, setBio] = useState(profile.bio);
  const [avatar, setAvatar] = useState(profile.avatar_url);
  const [banner, setBanner] = useState(profile.banner_url);
  const [taken, setTaken] = useState(false);
  const [busy, setBusy] = useState(false);
  const [accounts, setAccounts] = useState<SavedAccount[]>([]);
  const avatarInput = useRef<HTMLInputElement>(null);
  const bannerInput = useRef<HTMLInputElement>(null);

  useEffect(() => setAccounts(listAccounts().filter((a) => a.id !== me)), [me]);

  useEffect(() => {
    setTaken(false);
    if (username === profile.username || !isValidUsername(username)) return;
    const t = setTimeout(async () => {
      const { data } = await supabase.rpc("username_available", { _username: username });
      setTaken(data === false);
    }, 350);
    return () => clearTimeout(t);
  }, [username, profile.username]);

  async function upload(file: File | undefined, field: "avatar_url" | "banner_url") {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      notify(tr("اختر ملف صورة."));
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      notify(tr("الحد الأقصى لحجم الصورة 5 ميجابايت."));
      return;
    }
    setBusy(true);
    try {
      const path = await uploadFile("avatars", me, file, file.name.split(".").pop() ?? "png");
      const { error } = await supabase.from("profiles").update(field === "avatar_url" ? { avatar_url: path } : { banner_url: path }).eq("id", me);
      if (error) throw error;
      const old = field === "avatar_url" ? avatar : banner;
      if (old) void supabase.storage.from("avatars").remove([old]);
      if (field === "avatar_url") setAvatar(path);
      else setBanner(path);
      await qc.invalidateQueries({ queryKey: ["profile", me] });
      notify(field === "avatar_url" ? tr("تم تحديث الصورة الشخصية") : tr("تم تحديث البانر"));
    } catch (e) {
      notify(tr("تعذر رفع الصورة: ") + arError(e));
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    if (!displayName.trim()) {
      notify(tr("اسم العرض مطلوب."));
      return;
    }
    if (!isValidUsername(username)) {
      notify(tr("اسم المستخدم: 3 إلى 24 حرفًا إنجليزيًا صغيرًا أو رقمًا أو _."));
      return;
    }
    setBusy(true);
    const { error } = await supabase
      .from("profiles")
      .update({ display_name: displayName.trim(), username, bio: bio.trim() })
      .eq("id", me);
    setBusy(false);
    if (error) {
      notify(arError(error));
      return;
    }
    setAccountName(me, displayName.trim());
    await qc.invalidateQueries({ queryKey: ["profile", me] });
    notify(tr("تم تحديث الملف الشخصي"));
    onClose();
  }

  async function switchTo(account: SavedAccount) {
    await qc.cancelQueries();
    const { error } = await supabase.auth.setSession({ access_token: account.access_token, refresh_token: account.refresh_token });
    if (error) {
      forgetAccount(account.id);
      setAccounts(listAccounts().filter((a) => a.id !== me));
      notify(tr("انتهت جلسة هذا الحساب. أضفه من جديد."));
      return;
    }
    qc.clear();
    onClose();
  }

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

  return (
    <Modal onClose={onClose} label={tr("الملف الشخصي")}>
      <Banner path={banner}>
        <button className="upload-chip" disabled={busy} onClick={() => bannerInput.current?.click()}>
          <ImageUp size={12} /> {tr("تغيير البانر")}
        </button>
      </Banner>
      <div className="avatar-edit">
        <BigAvatar path={avatar} name={displayName || "?"} />
        <button className="link-btn" disabled={busy} onClick={() => avatarInput.current?.click()}>
          {tr("تغيير الصورة الشخصية")}
        </button>
      </div>
      <input ref={avatarInput} type="file" accept="image/*" hidden data-testid="avatar-input" onChange={(e) => { void upload(e.target.files?.[0], "avatar_url"); e.target.value = ""; }} />
      <input ref={bannerInput} type="file" accept="image/*" hidden data-testid="banner-input" onChange={(e) => { void upload(e.target.files?.[0], "banner_url"); e.target.value = ""; }} />
      <h2>{displayName || profile.display_name}</h2>
      <p className="muted" style={{ direction: "ltr", textAlign: "right" }}>
        @{profile.username} · {email}
      </p>
      <label>
        {tr("اسم العرض")}
        <input className="rtl" maxLength={40} value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
      </label>
      <label>
        {tr("اسم المستخدم")}
        <input maxLength={24} value={username} autoCapitalize="none" onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ""))} />
        {!isValidUsername(username) && <span className="hint bad-text">{tr("3 إلى 24: حروف إنجليزية صغيرة وأرقام و _")}</span>}
        {taken && <span className="hint bad-text">{tr("اسم المستخدم محجوز")}</span>}
      </label>
      <label>
        {tr("نبذة")}
        <textarea maxLength={300} value={bio} onChange={(e) => setBio(e.target.value)} placeholder={tr("عرّف بنفسك…")} dir="auto" />
      </label>
      <button className="primary full" disabled={busy || taken} onClick={() => void save()}>
        {tr("حفظ التغييرات")}
      </button>

      <div className="section-title">{tr("الحسابات على هذا الجهاز")}</div>
      {accounts.map((a) => (
        <button key={a.id} className="account-row" onClick={() => void switchTo(a)}>
          <div className="avatar">{(a.name[0] ?? "?").toUpperCase()}</div>
          <div className="grow">
            <b>{a.name}</b>
            <small>{a.email}</small>
          </div>
          <span className="hint">{tr("تبديل")}</span>
        </button>
      ))}
      <button className="outline-btn full" onClick={() => void navigate({ to: "/auth" })}>
        <UserPlus size={15} /> {tr("إضافة حساب آخر")}
      </button>
      <button className="outline-btn full" onClick={() => void signOut()}>
        <LogOut size={15} /> {tr("تسجيل الخروج")}
      </button>
    </Modal>
  );
}

export function UserProfileModal({ me, userId, friends, blockedIds, onClose }: { me: string; userId: string; friends: FriendData; blockedIds: string[]; onClose: () => void }) {
  const notify = useNotify();
  const qc = useQueryClient();
  const { data: profile } = useQuery({ queryKey: ["profile", userId], queryFn: () => fetchProfile(userId) });
  const isFriend = friends.friends.some((f) => f.profile.id === userId);
  const pending = [...friends.incoming, ...friends.outgoing].some((f) => f.profile.id === userId);
  const blocked = blockedIds.includes(userId);

  async function run(fn: () => Promise<void>, ok: string) {
    try {
      await fn();
      notify(ok);
    } catch (e) {
      notify(arError(e));
    }
    await Promise.all([qc.invalidateQueries({ queryKey: ["friends"] }), qc.invalidateQueries({ queryKey: ["blocked"] })]);
  }

  return (
    <Modal onClose={onClose} label={tr("ملف المستخدم")}>
      <Banner path={profile?.banner_url ?? null} />
      <BigAvatar path={profile?.avatar_url ?? null} name={profile?.display_name ?? "?"} />
      <h2>{profile?.display_name ?? "…"}</h2>
      <p className="muted">@{profile?.username ?? ""}</p>
      {profile?.bio && <p style={{ fontSize: 12, lineHeight: 1.8, whiteSpace: "pre-wrap" }}>{profile.bio}</p>}
      {userId !== me && profile && (
        <>
          {!isFriend && !pending && !blocked && (
            <button className="primary full" onClick={() => void run(() => sendFriendRequestTo(me, userId), tr("تم إرسال طلب الصداقة"))}>
              <UserPlus size={15} /> {tr("إضافة صديق")}
            </button>
          )}
          {isFriend && <div className="notice">{tr("أنتما صديقان.")}</div>}
          {pending && <div className="notice">{tr("يوجد طلب صداقة معلّق بينكما.")}</div>}
          {blocked ? (
            <button className="outline-btn full" onClick={() => void run(() => unblockUser(me, userId), tr("تم إلغاء الحظر"))}>
              {tr("إلغاء الحظر")}
            </button>
          ) : (
            <button className="danger-btn full" style={{ marginTop: 9 }} onClick={() => void run(() => blockUser(me, userId), tr("تم حظر المستخدم"))}>
              <Ban size={15} /> {tr("حظر المستخدم")}
            </button>
          )}
        </>
      )}
    </Modal>
  );
}

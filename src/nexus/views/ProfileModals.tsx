import { tr } from "@/nexus/lib/i18n";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Ban, Crown, ImageUp, LogOut, UserPlus } from "lucide-react";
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
      {url && /\.(mp4|webm|mov|m4v)$/i.test(path ?? "") ? (
        <video src={url} autoPlay muted loop playsInline aria-label={tr("بانر الملف الشخصي")} />
      ) : url ? (
        <img src={url} alt={tr("بانر الملف الشخصي")} />
      ) : null}
      {children}
    </div>
  );
}
function BigAvatar({ path, name }: { path: string | null; name: string }) {
  const url = useSignedUrl("avatars", path);
  return <div className="profile-big-avatar">{url ? <img src={url} alt={name} /> : (name[0] ?? "?").toUpperCase()}</div>;
}

function readVideoDuration(file: File): Promise<number> {
  return new Promise((resolve, reject) => {
    const video = document.createElement("video");
    const objectUrl = URL.createObjectURL(file);
    const cleanup = () => {
      URL.revokeObjectURL(objectUrl);
      video.onloadedmetadata = null;
      video.onerror = null;
      video.removeAttribute("src");
    };
    video.preload = "metadata";
    video.onloadedmetadata = () => {
      const duration = video.duration;
      cleanup();
      if (Number.isFinite(duration)) resolve(duration);
      else reject(new Error("Invalid video duration"));
    };
    video.onerror = () => {
      cleanup();
      reject(new Error("Unable to read video metadata"));
    };
    video.src = objectUrl;
  });
}

export function ProfileModal({ me, email, profile, isPremium, onClose }: { me: string; email: string; profile: Profile; isPremium: boolean; onClose: () => void }) {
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
    if (username === profile.username || !(isPremium ? /^[a-z0-9_]{2,24}$/.test(username) : isValidUsername(username))) return;
    const t = setTimeout(async () => {
      const { data } = await supabase.rpc("username_available", { _username: username });
      setTaken(data === false);
    }, 350);
    return () => clearTimeout(t);
  }, [username, profile.username, isPremium]);

  async function upload(file: File | undefined, field: "avatar_url" | "banner_url") {
    if (!file) return;
    const fileExtension = file.name.split(".").pop()?.toLowerCase() ?? "";
    const isBannerVideo = field === "banner_url" && (fileExtension === "mp4" || file.type === "video/mp4");
    const extension = isBannerVideo ? "mp4" : fileExtension || "png";
    if (!file.type.startsWith("image/") && !(isPremium && isBannerVideo)) {
      notify(tr("اختر صورة أو فيديو MP4 للبانر."));
      return;
    }
    if (file.size > (isBannerVideo ? 50 * 1024 * 1024 : 5 * 1024 * 1024)) {
      notify(isBannerVideo ? tr("الحد الأقصى للفيديو 50 ميجابايت.") : tr("الحد الأقصى لحجم الصورة 5 ميجابايت."));
      return;
    }
    if (isBannerVideo) {
      try {
        const duration = await readVideoDuration(file);
        if (duration > 5) {
          notify(tr("مدة فيديو البانر يجب ألا تتجاوز 5 ثوانٍ."));
          return;
        }
      } catch {
        notify(tr("تعذر قراءة الفيديو. اختر ملف MP4 صالحًا."));
        return;
      }
    }
    setBusy(true);
    try {
      if (isBannerVideo) notify("جاري رفع الفيديو… لا تقفل النافذة");
const uploadBlob = isBannerVideo
  ? new File([await file.arrayBuffer()], "banner.mp4", { type: "video/mp4" })
  : file;
      const path = await uploadFile("avatars", me, uploadBlob, extension || "png");
      const { error } = await supabase.from("profiles").update(field === "avatar_url" ? { avatar_url: path } : { banner_url: path }).eq("id", me);
      if (error) throw error;
      const old = field === "avatar_url" ? avatar : banner;
      if (old) void supabase.storage.from("avatars").remove([old]);
      if (field === "avatar_url") setAvatar(path);
      else setBanner(path);
      await qc.invalidateQueries({ queryKey: ["profile", me] });
      notify(field === "avatar_url" ? tr("تم تحديث الصورة الشخصية") : tr("تم تحديث البانر"));
    } catch (e) {
      const message = e instanceof Error ? e.message.toLowerCase() : "";
      notify(isBannerVideo && (message.includes("mime") || message.includes("not supported"))
        ? tr("التخزين لا يقبل video/mp4 حاليًا. يجب تفعيل نوع الفيديو في إعدادات التخزين.")
        : tr("تعذر رفع الصورة: ") + arError(e));
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    if (!displayName.trim()) {
      notify(tr("اسم العرض مطلوب."));
      return;
    }
    if (!(isPremium ? /^[a-z0-9_]{2,24}$/.test(username) : isValidUsername(username))) {
      notify(isPremium ? tr("اسم المستخدم للبريميوم: حرفان إلى 24 حرفًا.") : tr("اسم المستخدم: 3 إلى 24 حرفًا إنجليزيًا صغيرًا أو رقمًا أو _."));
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
      <input ref={bannerInput} type="file" accept={isPremium ? "image/*,.mp4,video/mp4" : "image/*"} hidden data-testid="banner-input" onChange={(e) => { void upload(e.target.files?.[0], "banner_url"); e.target.value = ""; }} />
      <h2>{displayName || profile.display_name}{isPremium && <Crown className="premium-crown-mini" size={14} aria-label={tr("بريميوم")} />}</h2>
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
        {!(isPremium ? /^[a-z0-9_]{2,24}$/.test(username) : isValidUsername(username)) && <span className="hint bad-text">{isPremium ? tr("البريميوم يسمح من حرفين إلى 24.") : tr("3 إلى 24: حروف إنجليزية صغيرة وأرقام و _")}</span>}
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

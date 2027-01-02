// Ported from src/nexus/lib/rules.ts and src/nexus/lib/invites.ts so the phone applies the website's rules.
// Keep the two in step when a rule changes. The database enforces the same rules again on every write.
export const USERNAME_RE = /^[a-z0-9_]{3,24}$/;
export const isValidUsername = (u: string) => USERNAME_RE.test(u);
/** What the website's username field keeps while typing. */
export const cleanUsername = (raw: string) => raw.toLowerCase().replace(/[^a-z0-9_]/g, "").slice(0, 24);

export type Role = "owner" | "admin" | "moderator" | "member";
export const ROLE_LABEL: Record<Role, string> = { owner: "المالك", admin: "مشرف", moderator: "مراقب", member: "عضو" };
const RANKS: Record<string, number> = { owner: 3, admin: 2, moderator: 1, member: 0 };
export const roleRank = (role: string | null | undefined) => (role ? (RANKS[role] ?? -1) : -1);
/** Moderators and above may delete other people's channel messages. */
export const canModerate = (role: string | null | undefined) => roleRank(role) >= 1;

export const isOnline = (lastSeen: string | null | undefined, now: number) =>
  !!lastSeen && now - Date.parse(lastSeen) < 150_000;

export const MAX_FILE_BYTES = 20 * 1024 * 1024;
export const MAX_AVATAR_BYTES = 5 * 1024 * 1024;
/** Longest video a regular account may send; Premium accounts may send longer ones. */
export const FREE_CLIP_SECONDS = 5;
export const MAX_GROUP_FRIENDS = 9;

/** Finds the invite code inside a link, a message that contains one, or a bare code. */
export function parseInviteCode(text: string): string | null {
  const m = /\/invite\/([a-z0-9]{3,20})(?![a-z0-9])/i.exec(text);
  return m?.[1] ? m[1].toLowerCase() : null;
}
export function inviteCodeFromInput(raw: string): string | null {
  const text = raw.trim();
  const fromLink = parseInviteCode(text);
  if (fromLink) return fromLink;
  return /^[a-z0-9]{3,20}$/i.test(text) ? text.toLowerCase() : null;
}

export function arError(e: unknown): string {
  const raw =
    e instanceof Error
      ? e.message
      : typeof e === "object" && e && "message" in e
        ? String((e as { message: unknown }).message)
        : String(e);
  const m = raw.toLowerCase();
  if (m.includes("invalid login credentials")) return "البريد الإلكتروني أو كلمة المرور غير صحيحة.";
  if (m.includes("email not confirmed")) return "لم يتم تأكيد بريدك بعد. افتح رسالة التحقق ثم سجّل الدخول.";
  if (m.includes("already registered")) return "هذا البريد مسجّل مسبقًا. سجّل الدخول بدلًا من ذلك.";
  if (m.includes("password should be")) return "كلمة المرور ضعيفة. استخدم 6 أحرف على الأقل.";
  if (m.includes("rate limit") || m.includes("security purposes")) return "محاولات كثيرة. انتظر قليلًا ثم حاول مجددًا.";
  if (m.includes("profiles_username_key")) return "اسم المستخدم محجوز. اختر اسمًا آخر.";
  if (m.includes("profiles_username_format")) return "اسم المستخدم: 3 إلى 24 حرفًا إنجليزيًا صغيرًا أو رقمًا أو _.";
  if (m.includes("friendships_pair_key")) return "يوجد طلب صداقة أو صداقة قائمة مع هذا المستخدم.";
  if (m.includes("server_join_limit")) return "وصلت إلى الحد الأقصى: 20 سيرفرًا.";
  if (m.includes("server_create_limit")) return "وصلت إلى الحد الأقصى لعدد السيرفرات التي تنشئها.";
  if (m.includes("clip_too_long")) return "المقاطع الأطول من 5 ثوانٍ متاحة لحسابات بريميوم فقط.";
  if (m.includes("animated_banner_premium")) return "البانر المتحرك متاح لحسابات بريميوم فقط.";
  if (m.includes("invalid invite code")) return "رمز الدعوة غير صحيح.";
  if (m.includes("row-level security") || m.includes("not allowed") || m.includes("permission denied"))
    return "ليست لديك صلاحية لتنفيذ هذا الإجراء.";
  if (m.includes("failed to fetch") || m.includes("network")) return "تعذر الاتصال بالخادم. تحقق من الإنترنت.";
  if (m.includes("exceeded the maximum allowed size") || m.includes("payload too large")) return "الملف أكبر من الحد المسموح.";
  if (/[\u0600-\u06FF]/.test(raw)) return raw;
  return "تعذر تنفيذ العملية. حاول مرة أخرى.";
}

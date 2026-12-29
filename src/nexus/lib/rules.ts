export const USERNAME_RE = /^[a-z0-9_]{3,24}$/;
export const isValidUsername = (u: string) => USERNAME_RE.test(u);

export type Role = "owner" | "admin" | "moderator" | "member";
export const ROLE_LABEL: Record<Role, string> = {
  owner: "المالك",
  admin: "مشرف",
  moderator: "مراقب",
  member: "عضو",
};
const RANKS: Record<string, number> = { owner: 3, admin: 2, moderator: 1, member: 0 };
export const roleRank = (role: string | null | undefined) => (role ? (RANKS[role] ?? -1) : -1);

/** Owners and admins manage channels, bots and server settings. */
export const canManageServer = (role: string | null | undefined) => roleRank(role) >= 2;
/** A role can only be changed by someone ranked above both the member and the new role. */
export const canSetRole = (mine: string | null | undefined, target: string, next: string) =>
  next !== "owner" &&
  roleRank(mine) >= 2 &&
  roleRank(mine) > roleRank(target) &&
  roleRank(mine) > roleRank(next);
/** Moderators and above can remove members ranked below them. */
export const canKick = (mine: string | null | undefined, target: string) =>
  roleRank(mine) >= 1 && roleRank(mine) > roleRank(target);

export const dmRoom = (a: string, b: string) => `dm:${[a, b].sort().join(":")}`;
export const channelRoom = (channelId: string) => `channel:${channelId}`;

export const isOnline = (lastSeen: string | null | undefined, now: number) =>
  !!lastSeen && now - Date.parse(lastSeen) < 150_000;

export function arError(e: unknown): string {
  const raw = e instanceof Error ? e.message : typeof e === "object" && e && "message" in e ? String((e as { message: unknown }).message) : String(e);
  const m = raw.toLowerCase();
  if (m.includes("invalid login credentials")) return "البريد الإلكتروني أو كلمة المرور غير صحيحة.";
  if (m.includes("email not confirmed")) return "لم يتم تأكيد بريدك بعد. افتح رسالة التحقق ثم سجّل الدخول.";
  if (m.includes("already registered")) return "هذا البريد مسجّل مسبقًا. سجّل الدخول بدلًا من ذلك.";
  if (m.includes("password should be")) return "كلمة المرور ضعيفة. استخدم 6 أحرف على الأقل.";
  if (m.includes("rate limit") || m.includes("security purposes")) return "محاولات كثيرة. انتظر قليلًا ثم حاول مجددًا.";
  if (m.includes("profiles_username_key")) return "اسم المستخدم محجوز. اختر اسمًا آخر.";
  if (m.includes("profiles_username_format")) return "اسم المستخدم: 3 إلى 24 حرفًا إنجليزيًا صغيرًا أو رقمًا أو _.";
  if (m.includes("friendships_pair_key")) return "يوجد طلب صداقة أو صداقة قائمة مع هذا المستخدم.";
  if (m.includes("bot_commands_unique")) return "هذا الأمر موجود مسبقًا لهذا البوت.";
  if (m.includes("row-level security") || m.includes("not allowed") || m.includes("permission denied")) return "ليست لديك صلاحية لتنفيذ هذا الإجراء.";
  if (m.includes("invalid invite code")) return "رمز الدعوة غير صحيح.";
  if (m.includes("failed to fetch") || m.includes("network")) return "تعذر الاتصال بالخادم. تحقق من الإنترنت.";
  return raw;
}

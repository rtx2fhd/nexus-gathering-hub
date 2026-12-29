import { tr } from "@/nexus/lib/i18n";
import type { Session } from "@supabase/supabase-js";

export type SavedAccount = {
  id: string;
  email: string;
  name: string;
  access_token: string;
  refresh_token: string;
};
const KEY = "nexus.accounts";

export function listAccounts(): SavedAccount[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? (parsed as SavedAccount[]) : [];
  } catch {
    return [];
  }
}
function save(list: SavedAccount[]) {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    /* storage unavailable */
  }
}
/** Keeps the newest tokens for every account signed in on this device, so the user can switch. */
export function rememberSession(session: Session) {
  const list = listAccounts();
  const prev = list.find((a) => a.id === session.user.id);
  const meta = session.user.user_metadata as Record<string, unknown> | undefined;
  const metaName = typeof meta?.["display_name"] === "string" ? (meta["display_name"] as string) : "";
  const next: SavedAccount = {
    id: session.user.id,
    email: session.user.email ?? "",
    name: prev?.name || metaName || (session.user.email ?? "").split("@")[0] || tr("عضو"),
    access_token: session.access_token,
    refresh_token: session.refresh_token,
  };
  save([next, ...list.filter((a) => a.id !== next.id)]);
}
export function setAccountName(id: string, name: string) {
  save(listAccounts().map((a) => (a.id === id ? { ...a, name } : a)));
}
export function forgetAccount(id: string) {
  save(listAccounts().filter((a) => a.id !== id));
}

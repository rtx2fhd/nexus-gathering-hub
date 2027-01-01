/** The address someone opens to join a server: <site>/invite/<code>. */
export const inviteLink = (origin: string, code: string) => `${origin.replace(/\/+$/, "")}/invite/${code}`;

/** Finds the invite code inside a link or a message that contains one. */
export function parseInviteCode(text: string): string | null {
  const m = /\/invite\/([a-z0-9]{3,20})(?![a-z0-9])/i.exec(text);
  return m?.[1] ? m[1].toLowerCase() : null;
}

// An invite opened before signing in waits here until the app opens.
const PENDING = "nexus.pendingInvite";
export function savePendingInvite(code: string) {
  try {
    localStorage.setItem(PENDING, code);
  } catch {
    // Storage blocked: the person can still paste the code by hand.
  }
}
export function takePendingInvite(): string | null {
  try {
    const code = localStorage.getItem(PENDING);
    if (code) localStorage.removeItem(PENDING);
    return code;
  } catch {
    return null;
  }
}

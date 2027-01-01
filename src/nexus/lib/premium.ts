export const PREMIUM_DEMO_DAYS = 30;

export type PremiumDemoState = { expiresAt: number };

export function premiumKey(userId: string) {
  return `nexus.premium-demo-active:${userId}`;
}

export function readPremiumState(userId: string): PremiumDemoState | null {
  try {
    const raw = localStorage.getItem(premiumKey(userId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PremiumDemoState>;
    if (typeof parsed.expiresAt !== "number") return null;
    if (parsed.expiresAt <= Date.now()) {
      localStorage.removeItem(premiumKey(userId));
      return null;
    }
    return { expiresAt: parsed.expiresAt };
  } catch {
    return null;
  }
}

export function grantPremium(userId: string, days = PREMIUM_DEMO_DAYS) {
  localStorage.setItem(premiumKey(userId), JSON.stringify({ expiresAt: Date.now() + days * 24 * 60 * 60 * 1000 }));
}

export function revokePremium(userId: string) {
  localStorage.removeItem(premiumKey(userId));
}

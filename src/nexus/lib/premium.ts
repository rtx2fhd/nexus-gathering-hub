import { supabase } from "@/integrations/supabase/client";

export const PREMIUM_DEMO_DAYS = 30;
export type PremiumDemoState = { expiresAt: number };

export function premiumKey(userId: string) {
  return `nexus.premium-demo-active:${userId}`;
}

export function readPremiumState(userId: string): PremiumDemoState | null {
  try {
    const raw = localStorage.getItem(premiumKey(userId));
    if (!raw) return null;
    const { expiresAt } = JSON.parse(raw) as Partial<PremiumDemoState>;
    return typeof expiresAt === "number" && expiresAt > Date.now() ? { expiresAt } : null;
  } catch {
    return null;
  }
}

export function grantPremium(userId: string, days = PREMIUM_DEMO_DAYS) {
  localStorage.setItem(premiumKey(userId), JSON.stringify({ expiresAt: Date.now() + days * 86400000 }));
}

export function revokePremium(userId: string) {
  localStorage.removeItem(premiumKey(userId));
}

async function syncPremium(userId: string) {
  const { data, error } = await supabase
    .from("premium_memberships")
    .select("premium_until")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) return;
  if (data) {
    localStorage.setItem(premiumKey(userId), JSON.stringify({ expiresAt: Date.parse(data.premium_until) }));
  } else {
    revokePremium(userId);
  }
}

if (typeof window !== "undefined") {
  supabase.auth.onAuthStateChange((_event, session) => {
    const id = session?.user.id;
    if (id) setTimeout(() => void syncPremium(id), 0);
  });
}

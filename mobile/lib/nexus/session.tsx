import type { Session } from "@supabase/supabase-js";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

import { supabase } from "./supabase";

// undefined while the saved session is being read, null when signed out.
const SessionContext = createContext<Session | null | undefined>(undefined);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((_event, next) => setSession(next));
    void supabase.auth.getSession().then(({ data: current }) => setSession((s) => (s === undefined ? current.session : s)));
    return () => data.subscription.unsubscribe();
  }, []);
  useEffect(() => {
    // The website shows who is online from this heartbeat.
    if (!session) return;
    const beat = () => void supabase.rpc("touch_presence").then(() => undefined);
    beat();
    const timer = setInterval(beat, 60_000);
    return () => clearInterval(timer);
  }, [session?.user.id]);
  return <SessionContext.Provider value={session}>{children}</SessionContext.Provider>;
}

export const useSession = () => useContext(SessionContext);
/** The signed-in account's id. Screens behind the sign-in guard always have one. */
export function useMe(): string {
  return useContext(SessionContext)?.user.id ?? "";
}

import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export type IceServer = { urls: string[]; username?: string; credential?: string };

// Signed-in users get the connection servers for calls. A TURN relay is optional and comes
// from server-side secrets, so its credentials are never bundled into the browser code.
export const getIceServers = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async (): Promise<{ iceServers: IceServer[]; hasTurn: boolean }> => {
    const iceServers: IceServer[] = [
      { urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] },
    ];
    const urls = (process.env["TURN_URLS"] ?? "")
      .split(",")
      .map((u) => u.trim())
      .filter(Boolean);
    const username = process.env["TURN_USERNAME"];
    const credential = process.env["TURN_CREDENTIAL"];
    const hasTurn = urls.length > 0 && !!username && !!credential;
    if (hasTurn) iceServers.push({ urls, username: username as string, credential: credential as string });
    return { iceServers, hasTurn };
  });

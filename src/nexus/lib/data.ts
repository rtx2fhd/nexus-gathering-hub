import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";

export type Profile = Tables<"profiles">;
export type Server = Tables<"servers">;
export type Channel = Tables<"channels">;
export type Member = Tables<"server_members">;
export type Message = Tables<"messages">;
export type Bot = Tables<"bots"> & { bot_commands: Tables<"bot_commands">[] };
export type BotCommand = Tables<"bot_commands">;
export type Participant = Tables<"call_participants">;

export type FriendEntry = { friendshipId: string; profile: Profile };
export type FriendData = { friends: FriendEntry[]; incoming: FriendEntry[]; outgoing: FriendEntry[] };

export async function fetchProfile(id: string): Promise<Profile | null> {
  const { data, error } = await supabase.from("profiles").select("*").eq("id", id).maybeSingle();
  if (error) throw error;
  return data;
}
export async function fetchProfiles(ids: string[]): Promise<Profile[]> {
  if (!ids.length) return [];
  const { data, error } = await supabase.from("profiles").select("*").in("id", ids);
  if (error) throw error;
  return data;
}
export async function fetchFriends(me: string): Promise<FriendData> {
  const { data, error } = await supabase
    .from("friendships")
    .select("*")
    .or(`requester_id.eq.${me},receiver_id.eq.${me}`)
    .order("created_at");
  if (error) throw error;
  const otherId = (f: (typeof data)[number]) => (f.requester_id === me ? f.receiver_id : f.requester_id);
  const profiles = new Map((await fetchProfiles(data.map(otherId))).map((p) => [p.id, p]));
  const out: FriendData = { friends: [], incoming: [], outgoing: [] };
  for (const f of data) {
    const profile = profiles.get(otherId(f));
    if (!profile) continue;
    const entry = { friendshipId: f.id, profile };
    if (f.status === "accepted") out.friends.push(entry);
    else if (f.receiver_id === me) out.incoming.push(entry);
    else out.outgoing.push(entry);
  }
  return out;
}
export async function fetchBlocked(me: string): Promise<Profile[]> {
  const { data, error } = await supabase.from("user_blocks").select("blocked_id").eq("blocker_id", me);
  if (error) throw error;
  return fetchProfiles(data.map((b) => b.blocked_id));
}
export async function fetchServers(): Promise<Server[]> {
  const { data, error } = await supabase.from("servers").select("*").order("created_at");
  if (error) throw error;
  return data;
}
export async function fetchChannels(serverId: string): Promise<Channel[]> {
  const { data, error } = await supabase
    .from("channels")
    .select("*")
    .eq("server_id", serverId)
    .order("position")
    .order("created_at");
  if (error) throw error;
  return data;
}
export type MemberRow = Member & { profile: Profile | null };
export async function fetchMembers(serverId: string): Promise<MemberRow[]> {
  const { data, error } = await supabase
    .from("server_members")
    .select("*")
    .eq("server_id", serverId)
    .order("joined_at");
  if (error) throw error;
  const profiles = new Map((await fetchProfiles(data.map((m) => m.user_id))).map((p) => [p.id, p]));
  return data.map((m) => ({ ...m, profile: profiles.get(m.user_id) ?? null }));
}
export async function fetchBots(serverId: string): Promise<Bot[]> {
  const { data, error } = await supabase
    .from("bots")
    .select("*, bot_commands(*)")
    .eq("server_id", serverId)
    .order("created_at");
  if (error) throw error;
  return data;
}
export type ChatTarget = { kind: "dm"; other: string } | { kind: "channel"; channelId: string };
export async function fetchMessages(me: string, target: ChatTarget): Promise<Message[]> {
  let q = supabase.from("messages").select("*").order("created_at", { ascending: false }).order("id").limit(150);
  q =
    target.kind === "channel"
      ? q.eq("channel_id", target.channelId)
      : q.or(
          `and(sender_id.eq.${me},recipient_id.eq.${target.other}),and(sender_id.eq.${target.other},recipient_id.eq.${me})`,
        );
  const { data, error } = await q;
  if (error) throw error;
  return data.reverse();
}
/** Active people per call room, ignoring anyone whose heartbeat stopped. */
export async function fetchRoomCounts(rooms: string[]): Promise<Record<string, number>> {
  if (!rooms.length) return {};
  const since = new Date(Date.now() - 60_000).toISOString();
  const { data, error } = await supabase
    .from("call_participants")
    .select("room_id")
    .in("room_id", rooms)
    .eq("active", true)
    .gt("last_seen", since);
  if (error) throw error;
  const out: Record<string, number> = {};
  for (const r of data) out[r.room_id] = (out[r.room_id] ?? 0) + 1;
  return out;
}
export async function signedUrl(bucket: "avatars" | "attachments", path: string): Promise<string | null> {
  const { data, error } = await supabase.storage.from(bucket).createSignedUrl(path, 3600);
  if (error) return null;
  return data.signedUrl;
}
export async function uploadFile(bucket: "avatars" | "attachments", me: string, file: Blob, ext: string) {
  const safe = ext.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 8) || "bin";
  const path = `${me}/${crypto.randomUUID()}.${safe}`;
  const { error } = await supabase.storage.from(bucket).upload(path, file, {
    contentType: file.type || "application/octet-stream",
  });
  if (error) throw error;
  return path;
}

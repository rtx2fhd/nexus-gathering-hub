// The phone's reads and writes. Ported from src/nexus/lib/data.ts and actions.ts: same tables, same filters,
// and the database's row-level security decides what each account may see or change.
import { randomUUID } from "expo-crypto";
import { File } from "expo-file-system";
import { Platform } from "react-native";

import type { Tables } from "../../../src/integrations/supabase/types";
import { loose, supabase } from "./supabase";

export type Profile = Tables<"profiles">;
export type Server = Tables<"servers">;
export type Channel = Tables<"channels">;
export type Message = Tables<"messages">;
export type Bucket = "avatars" | "attachments";

export type FriendEntry = { friendshipId: string; profile: Profile };
export type FriendData = { friends: FriendEntry[]; incoming: FriendEntry[]; outgoing: FriendEntry[] };

export async function fetchProfile(id: string): Promise<Profile | null> {
  const { data, error } = await supabase.from("profiles").select("*").eq("id", id).maybeSingle();
  if (error) throw error;
  return data;
}
export async function fetchProfiles(ids: string[]): Promise<Profile[]> {
  const unique = [...new Set(ids)];
  if (!unique.length) return [];
  const { data, error } = await supabase.from("profiles").select("*").in("id", unique);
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

export async function sendFriendRequest(me: string, rawUsername: string) {
  const username = rawUsername.trim().replace(/^@/, "").toLowerCase();
  if (!username) throw new Error("اكتب اسم المستخدم.");
  const { data, error } = await supabase.rpc("find_user_id_by_username", { _username: username });
  if (error) throw error;
  if (!data) throw new Error("لم نعثر على مستخدم بهذا الاسم.");
  if (data === me) throw new Error("هذا حسابك أنت.");
  const { data: blocked } = await supabase.rpc("is_blocked_between", { _a: me, _b: data });
  if (blocked) throw new Error("لا يمكن إرسال طلب صداقة لهذا المستخدم.");
  const { error: insertError } = await supabase.from("friendships").insert({ requester_id: me, receiver_id: data });
  if (insertError) throw insertError;
}
export async function acceptFriend(friendshipId: string) {
  const { error } = await supabase.from("friendships").update({ status: "accepted" }).eq("id", friendshipId);
  if (error) throw error;
}
export async function removeFriendship(friendshipId: string) {
  const { error } = await supabase.from("friendships").delete().eq("id", friendshipId);
  if (error) throw error;
}
export async function blockUser(me: string, userId: string) {
  const { error } = await supabase.from("user_blocks").insert({ blocker_id: me, blocked_id: userId });
  if (error && !error.message.includes("duplicate")) throw error;
}
export async function unblockUser(me: string, userId: string) {
  const { error } = await supabase.from("user_blocks").delete().eq("blocker_id", me).eq("blocked_id", userId);
  if (error) throw error;
}

export async function fetchServers(): Promise<Server[]> {
  const { data, error } = await supabase.from("servers").select("*").order("created_at");
  if (error) throw error;
  return data;
}
export async function fetchServer(id: string): Promise<Server | null> {
  const { data, error } = await supabase.from("servers").select("*").eq("id", id).maybeSingle();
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
export async function fetchChannel(id: string): Promise<Channel | null> {
  const { data, error } = await supabase.from("channels").select("*").eq("id", id).maybeSingle();
  if (error) throw error;
  return data;
}
export async function fetchMyRole(serverId: string, me: string): Promise<string | null> {
  const { data, error } = await supabase
    .from("server_members")
    .select("role")
    .eq("server_id", serverId)
    .eq("user_id", me)
    .maybeSingle();
  if (error) throw error;
  return data?.role ?? null;
}
export async function countMembers(serverId: string): Promise<number> {
  const { count, error } = await supabase
    .from("server_members")
    .select("user_id", { count: "exact", head: true })
    .eq("server_id", serverId);
  if (error) throw error;
  return count ?? 0;
}
export async function joinServer(code: string): Promise<string> {
  const { data, error } = await supabase.rpc("join_server", { _code: code });
  if (error) throw error;
  return data;
}
export async function fetchBotNames(ids: string[]): Promise<Map<string, { name: string; color: string }>> {
  const unique = [...new Set(ids)];
  if (!unique.length) return new Map();
  const { data, error } = await supabase.from("bots").select("id,name,color").in("id", unique);
  if (error) throw error;
  return new Map(data.map((b) => [b.id, { name: b.name, color: b.color }]));
}

export type ChatTarget =
  | { kind: "dm"; id: string }
  | { kind: "channel"; id: string }
  | { kind: "group"; id: string };

/** One row of any conversation, whichever table it came from. */
export type ChatMessage = {
  id: string;
  senderId: string | null;
  botId: string | null;
  content: string;
  createdAt: string;
  attachmentPath: string | null;
  attachmentType: string | null;
  attachmentName: string | null;
};
const fromMessage = (m: Message): ChatMessage => ({
  id: m.id,
  senderId: m.sender_id,
  botId: m.bot_id,
  content: m.content,
  createdAt: m.created_at,
  attachmentPath: m.attachment_path,
  attachmentType: m.attachment_type,
  attachmentName: m.attachment_name,
});

/** The newest 150 messages, newest first (the list on screen is drawn from the bottom up). */
export async function fetchMessages(me: string, target: ChatTarget): Promise<ChatMessage[]> {
  if (target.kind === "group") {
    const { data, error } = await loose
      .from("group_messages")
      .select("*")
      .eq("group_id", target.id)
      .order("created_at", { ascending: false })
      .limit(150);
    if (error) throw error;
    return (data as { id: string; sender_id: string | null; content: string; created_at: string }[]).map((m) => ({
      id: m.id,
      senderId: m.sender_id,
      botId: null,
      content: m.content ?? "",
      createdAt: m.created_at,
      attachmentPath: null,
      attachmentType: null,
      attachmentName: null,
    }));
  }
  let q = supabase.from("messages").select("*").order("created_at", { ascending: false }).order("id").limit(150);
  q =
    target.kind === "channel"
      ? q.eq("channel_id", target.id)
      : q.or(
          `and(sender_id.eq.${me},recipient_id.eq.${target.id}),and(sender_id.eq.${target.id},recipient_id.eq.${me})`,
        );
  const { data, error } = await q;
  if (error) throw error;
  return data.map(fromMessage);
}

export type Attachment = { path: string; type: "image" | "video" | "file"; name: string; seconds?: number };
export async function sendMessage(me: string, target: ChatTarget, content: string, attachment?: Attachment) {
  if (target.kind === "group") {
    const { error } = await loose.from("group_messages").insert({ group_id: target.id, content });
    if (error) throw error;
    return;
  }
  const where = target.kind === "channel" ? { channel_id: target.id } : { recipient_id: target.id };
  const { error } = await supabase.from("messages").insert({
    sender_id: me,
    ...where,
    content,
    ...(attachment
      ? {
          attachment_path: attachment.path,
          attachment_type: attachment.type,
          attachment_name: attachment.name,
          ...(attachment.seconds === undefined ? {} : { attachment_seconds: attachment.seconds }),
        }
      : {}),
  });
  if (error) throw error;
}
export async function deleteMessage(id: string) {
  const { error } = await supabase.from("messages").delete().eq("id", id);
  if (error) throw error;
}

/** The latest private message with each person, keyed by the other person's id. */
export async function fetchLastDirectMessages(me: string): Promise<Map<string, ChatMessage>> {
  const { data, error } = await supabase
    .from("messages")
    .select("*")
    .is("channel_id", null)
    .order("created_at", { ascending: false })
    .order("id")
    .limit(300);
  if (error) throw error;
  const out = new Map<string, ChatMessage>();
  for (const m of data) {
    const other = m.sender_id === me ? m.recipient_id : m.sender_id;
    if (other && !out.has(other)) out.set(other, fromMessage(m));
  }
  return out;
}

export type Group = { id: string; name: string };
export type Person = { id: string; display_name: string; username?: string | null; avatar_url?: string | null };
export async function fetchGroups(): Promise<Group[]> {
  const { data, error } = await loose.from("group_chats").select("*").order("created_at", { ascending: false });
  if (error) throw error;
  return data as Group[];
}
export async function fetchGroup(id: string): Promise<Group | null> {
  const { data, error } = await loose.from("group_chats").select("*").eq("id", id).maybeSingle();
  if (error) throw error;
  return data as Group | null;
}
export async function fetchGroupPeople(groupId: string): Promise<Person[]> {
  const { data, error } = await loose.rpc("group_people", { _group: groupId });
  if (error) throw error;
  return (data ?? []) as Person[];
}
export async function createGroup(name: string, members: string[]) {
  const { error } = await loose.rpc("create_group", { _name: name, _members: members });
  if (error) throw error;
}

export async function isPremium(me: string): Promise<boolean> {
  const { data, error } = await supabase
    .from("premium_memberships")
    .select("premium_until")
    .eq("user_id", me)
    .maybeSingle();
  if (error || !data) return false;
  return Date.parse(data.premium_until) > Date.now();
}

const signedCache = new Map<string, { url: string; until: number }>();
/** A short-lived link to a private file; buckets are private, so nothing is readable without one. */
export async function signedUrl(bucket: Bucket, path: string): Promise<string | null> {
  const key = `${bucket}/${path}`;
  const hit = signedCache.get(key);
  if (hit && hit.until > Date.now()) return hit.url;
  const { data, error } = await supabase.storage.from(bucket).createSignedUrl(path, 3600);
  if (error) return null;
  signedCache.set(key, { url: data.signedUrl, until: Date.now() + 45 * 60_000 });
  return data.signedUrl;
}

export type PickedFile = { uri: string; name: string; mime: string };
export async function uploadFile(bucket: Bucket, me: string, file: PickedFile): Promise<string> {
  const rawExt = file.name.includes(".") ? (file.name.split(".").pop() ?? "bin") : "bin";
  const ext = rawExt.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 8) || "bin";
  const path = `${me}/${randomUUID()}.${ext}`;
  const body = Platform.OS === "web" ? await (await fetch(file.uri)).arrayBuffer() : await new File(file.uri).arrayBuffer();
  const { error } = await supabase.storage.from(bucket).upload(path, body, {
    contentType: file.mime || "application/octet-stream",
  });
  if (error) throw error;
  return path;
}

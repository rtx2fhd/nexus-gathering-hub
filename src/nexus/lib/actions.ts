import { tr } from "@/nexus/lib/i18n";
import { supabase } from "@/integrations/supabase/client";

export async function sendFriendRequest(me: string, rawUsername: string) {
  const username = rawUsername.trim().replace(/^@/, "").toLowerCase();
  if (!username) throw new Error(tr("اكتب اسم المستخدم."));
  const { data, error } = await supabase.rpc("find_user_id_by_username", { _username: username });
  if (error) throw error;
  if (!data) throw new Error(tr("لم نعثر على مستخدم بهذا الاسم."));
  await sendFriendRequestTo(me, data);
}
export async function sendFriendRequestTo(me: string, userId: string) {
  if (userId === me) throw new Error(tr("هذا حسابك أنت."));
  const { data: blocked } = await supabase.rpc("is_blocked_between", { _a: me, _b: userId });
  if (blocked) throw new Error(tr("لا يمكن إرسال طلب صداقة لهذا المستخدم."));
  const { error } = await supabase.from("friendships").insert({ requester_id: me, receiver_id: userId });
  if (error) throw error;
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

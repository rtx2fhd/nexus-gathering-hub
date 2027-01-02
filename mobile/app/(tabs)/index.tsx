import { router } from "expo-router";
import { useEffect, useState } from "react";
import { KeyboardAvoidingView, Platform, RefreshControl, SectionList, View } from "react-native";

import { Avatar, Btn, Field, IconBtn, ListSkeleton, LoadFailed, Notice, Row, ScreenTitle, SectionTitle, T, useTabEdges } from "@/components/nexus/ui";
import { useToast } from "@/components/ui/Toast";
import { readable } from "@/lib/layout";
import {
  acceptFriend,
  blockUser,
  fetchBlocked,
  fetchFriends,
  removeFriendship,
  sendFriendRequest,
  unblockUser,
  type Profile,
} from "@/lib/nexus/data";
import { arError, isOnline } from "@/lib/nexus/rules";
import { useMe } from "@/lib/nexus/session";
import { supabase } from "@/lib/nexus/supabase";
import { useLoad } from "@/lib/nexus/useLoad";
import { useThemeColors } from "@/lib/theme";

type Kind = "incoming" | "outgoing" | "friend" | "blocked";
type Item = { key: string; kind: Kind; profile: Profile; friendshipId?: string };

export default function FriendsScreen() {
  const me = useMe();
  const c = useThemeColors();
  const edges = useTabEdges();
  const toast = useToast();
  const [username, setUsername] = useState("");
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState("");
  // Blocking also ends the friendship and cannot be undone, so it asks once, in the row itself.
  const [confirmBlock, setConfirmBlock] = useState<string | null>(null);
  const { data, failed, refreshing, reload } = useLoad(
    async () => ({ friends: await fetchFriends(me), blocked: await fetchBlocked(me) }),
    [me],
  );

  useEffect(() => {
    const channel = supabase
      .channel(`friends-${me}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "friendships" }, () => void reload())
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [me, reload]);

  async function act(run: () => Promise<void>, done: string) {
    try {
      await run();
      toast.show({ message: done });
    } catch (e) {
      toast.show({ message: arError(e) });
    }
    setConfirmBlock(null);
    await reload();
  }

  async function add() {
    setError("");
    setAdding(true);
    try {
      await sendFriendRequest(me, username);
      setUsername("");
      toast.show({ message: "أُرسل طلب الصداقة" });
      await reload();
    } catch (e) {
      setError(arError(e));
    } finally {
      setAdding(false);
    }
  }

  const f = data?.friends;
  const entries = (list: { friendshipId: string; profile: Profile }[], kind: Kind): Item[] =>
    list.map((e) => ({ key: `${kind}-${e.profile.id}`, kind, profile: e.profile, friendshipId: e.friendshipId }));
  const sections = data && f
    ? [
        { title: "طلبات واردة", data: entries(f.incoming, "incoming") },
        { title: "طلبات مرسلة", data: entries(f.outgoing, "outgoing") },
        { title: "أصدقاؤك", data: entries(f.friends, "friend") },
        { title: "المحظورون", data: data.blocked.map((p): Item => ({ key: `blocked-${p.id}`, kind: "blocked", profile: p })) },
      ].filter((s) => s.data.length > 0)
    : [];
  const now = Date.now();

  function actions(item: Item) {
    const p = item.profile;
    const fid = item.friendshipId ?? "";
    if (confirmBlock === p.id) {
      return (
        <View className="flex-row items-center gap-stack">
          <Btn label="حظر" variant="danger" className="min-h-[44px]" onPress={() => void act(() => blockUser(me, p.id), `تم حظر ${p.display_name}`)} />
          <IconBtn icon="close" label="إلغاء" onPress={() => setConfirmBlock(null)} />
        </View>
      );
    }
    if (item.kind === "blocked") {
      return <IconBtn icon="unblock" label={`إلغاء حظر ${p.display_name}`} onPress={() => void act(() => unblockUser(me, p.id), "أُلغي الحظر")} />;
    }
    return (
      <View className="flex-row items-center gap-stack">
        {item.kind === "incoming" ? (
          <IconBtn icon="check" tone="success" label={`قبول ${p.display_name}`} onPress={() => void act(() => acceptFriend(fid), "صرتما صديقين")} />
        ) : null}
        <IconBtn
          icon={item.kind === "friend" ? "personRemove" : "close"}
          label={item.kind === "incoming" ? `رفض ${p.display_name}` : item.kind === "outgoing" ? `إلغاء الطلب إلى ${p.display_name}` : `إزالة ${p.display_name} من الأصدقاء`}
          onPress={() => void act(() => removeFriendship(fid), item.kind === "friend" ? "أُزيل من الأصدقاء" : "أُلغي الطلب")}
        />
        <IconBtn icon="block" tone="danger" label={`حظر ${p.display_name}`} onPress={() => setConfirmBlock(p.id)} />
      </View>
    );
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : "height"}>
      <SectionList
        className="flex-1 bg-background"
        sections={sections}
        keyExtractor={(item) => item.key}
        keyboardShouldPersistTaps="handled"
        stickySectionHeadersEnabled={false}
        contentContainerStyle={[readable, edges]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void reload(true)} tintColor={c.primary} />}
        ListHeaderComponent={
          <View>
            <ScreenTitle>الأصدقاء</ScreenTitle>
            <View className="gap-stack px-margin">
              <View className="flex-row items-end gap-stack">
                <View className="flex-1">
                  <Field
                    label="أضف صديقًا باسم المستخدم"
                    value={username}
                    onChangeText={setUsername}
                    placeholder="username"
                    autoCapitalize="none"
                    autoCorrect={false}
                    maxLength={25}
                    returnKeyType="send"
                    onSubmitEditing={() => void add()}
                  />
                </View>
                <IconBtn icon="personAdd" tone="primary" label="إرسال طلب الصداقة" disabled={adding || !username.trim()} onPress={() => void add()} />
              </View>
              <Notice text={error} tone="error" />
            </View>
            {failed ? <LoadFailed what="قائمة الأصدقاء" onRetry={() => void reload()} /> : !data ? <ListSkeleton /> : undefined}
          </View>
        }
        renderSectionHeader={({ section }) => <SectionTitle>{section.title}</SectionTitle>}
        renderItem={({ item }) => (
          <Row
            title={item.profile.display_name}
            subtitle={`@${item.profile.username}`}
            leading={<Avatar name={item.profile.display_name} path={item.profile.avatar_url} online={item.kind === "friend" && isOnline(item.profile.last_seen_at, now)} />}
            trailing={actions(item)}
            {...(item.kind === "friend"
              ? { onPress: () => router.push({ pathname: "/chat/[kind]/[id]", params: { kind: "dm", id: item.profile.id, name: item.profile.display_name } }) }
              : {})}
          />
        )}
        ListEmptyComponent={
          data ? (
            <T center className="px-margin pt-group text-muted-foreground">
              لا أصدقاء بعد. اكتب اسم مستخدم في الأعلى لإرسال أول طلب صداقة.
            </T>
          ) : undefined
        }
      />
    </KeyboardAvoidingView>
  );
}

import { router } from "expo-router";
import { useEffect } from "react";
import { RefreshControl, SectionList, View } from "react-native";

import { Avatar, Btn, Icon, ListSkeleton, LoadFailed, Row, ScreenTitle, SectionTitle, T, useTabEdges } from "@/components/nexus/ui";
import { readable } from "@/lib/layout";
import { fetchFriends, fetchGroups, fetchLastDirectMessages, type ChatMessage, type Group, type Profile } from "@/lib/nexus/data";
import { isOnline } from "@/lib/nexus/rules";
import { useMe } from "@/lib/nexus/session";
import { supabase } from "@/lib/nexus/supabase";
import { useLoad } from "@/lib/nexus/useLoad";
import { useThemeColors } from "@/lib/theme";

type Item = { key: string; group: Group } | { key: string; profile: Profile; last?: ChatMessage };

function preview(m: ChatMessage | undefined, me: string) {
  if (!m) return "ابدأ المحادثة";
  const text =
    m.content ||
    (m.attachmentType === "image" ? "صورة" : m.attachmentType === "video" ? "مقطع فيديو" : m.attachmentType === "audio" ? "رسالة صوتية" : "ملف");
  return m.senderId === me ? `أنت: ${text}` : text;
}
const clock = (iso: string) => new Date(iso).toLocaleTimeString("ar-SA", { hour: "2-digit", minute: "2-digit" });

export default function ChatsScreen() {
  const me = useMe();
  const c = useThemeColors();
  const edges = useTabEdges();
  const { data, failed, refreshing, reload } = useLoad(async () => {
    const [friends, last, groups] = await Promise.all([
      fetchFriends(me),
      fetchLastDirectMessages(me),
      // Group chats may be missing on an older backend; private chats still load.
      fetchGroups().catch(() => [] as Group[]),
    ]);
    const direct = friends.friends
      .map((f) => ({ key: `dm-${f.profile.id}`, profile: f.profile, last: last.get(f.profile.id) }))
      .sort((a, b) => (b.last?.createdAt ?? "").localeCompare(a.last?.createdAt ?? ""));
    return { direct, groups };
  }, [me]);

  useEffect(() => {
    const channel = supabase
      .channel(`chat-list-${me}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages", filter: `recipient_id=eq.${me}` }, () => void reload())
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [me, reload]);

  const sections: { title: string; data: Item[] }[] = data
    ? [
        { title: "القروبات", data: data.groups.map((g) => ({ key: `g-${g.id}`, group: g })) },
        { title: "الرسائل الخاصة", data: data.direct },
      ].filter((s) => s.data.length > 0)
    : [];
  const now = Date.now();

  return (
    <SectionList
      className="flex-1 bg-background"
      sections={sections}
      keyExtractor={(item) => item.key}
      stickySectionHeadersEnabled={false}
      contentContainerStyle={[readable, edges]}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void reload(true)} tintColor={c.primary} />}
      ListHeaderComponent={
        <View>
          <ScreenTitle>المحادثات</ScreenTitle>
          <View className="px-margin">
            <Btn label="قروب جديد" icon="add" variant="quiet" onPress={() => router.push("/group/new")} />
          </View>
          {failed ? <LoadFailed what="المحادثات" onRetry={() => void reload()} /> : !data ? <ListSkeleton /> : undefined}
        </View>
      }
      renderSectionHeader={({ section }) => <SectionTitle>{section.title}</SectionTitle>}
      renderItem={({ item }) =>
        "group" in item ? (
          <Row
            title={item.group.name}
            subtitle="قروب"
            leading={
              <View className="h-[44px] w-[44px] items-center justify-center rounded-full bg-secondary">
                <Icon name="group" size={22} color={c.success} />
              </View>
            }
            onPress={() => router.push({ pathname: "/chat/[kind]/[id]", params: { kind: "group", id: item.group.id, name: item.group.name } })}
          />
        ) : (
          <Row
            title={item.profile.display_name}
            subtitle={preview(item.last, me)}
            leading={<Avatar name={item.profile.display_name} path={item.profile.avatar_url} online={isOnline(item.profile.last_seen_at, now)} />}
            trailing={
              item.last ? <T className="text-[13px] leading-[20px] text-muted-foreground">{clock(item.last.createdAt)}</T> : undefined
            }
            onPress={() => router.push({ pathname: "/chat/[kind]/[id]", params: { kind: "dm", id: item.profile.id, name: item.profile.display_name } })}
          />
        )
      }
      ListEmptyComponent={
        data ? (
          <View className="items-center gap-item px-margin pt-group">
            <T center className="text-muted-foreground">
              الرسائل الخاصة بين الأصدقاء فقط. أضف صديقًا لتبدأ أول محادثة.
            </T>
            <Btn label="إضافة صديق" variant="quiet" icon="personAdd" onPress={() => router.navigate("/")} />
          </View>
        ) : undefined
      }
    />
  );
}

import { router, Stack, useLocalSearchParams } from "expo-router";
import { FlatList, RefreshControl, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Icon, ListSkeleton, LoadFailed, Row, SectionTitle, T } from "@/components/nexus/ui";
import { readable } from "@/lib/layout";
import { countMembers, fetchChannels, fetchMyRole, fetchServer } from "@/lib/nexus/data";
import { ROLE_LABEL, type Role } from "@/lib/nexus/rules";
import { useMe } from "@/lib/nexus/session";
import { useLoad } from "@/lib/nexus/useLoad";
import { useThemeColors } from "@/lib/theme";

export default function ServerScreen() {
  const { id, name } = useLocalSearchParams<{ id: string; name?: string }>();
  const me = useMe();
  const c = useThemeColors();
  const insets = useSafeAreaInsets();
  const { data, failed, refreshing, reload } = useLoad(async () => {
    const [server, channels, role, members] = await Promise.all([fetchServer(id), fetchChannels(id), fetchMyRole(id, me), countMembers(id)]);
    return { server, role, members, text: channels.filter((ch) => ch.kind === "text"), voice: channels.filter((ch) => ch.kind !== "text").length };
  }, [id, me]);

  const title = data?.server?.name ?? name ?? "السيرفر";
  const role = data?.role && data.role in ROLE_LABEL ? ROLE_LABEL[data.role as Role] : null;
  return (
    <>
      <Stack.Screen options={{ title }} />
      <FlatList
        className="flex-1 bg-background"
        data={data?.text ?? []}
        keyExtractor={(ch) => ch.id}
        contentContainerStyle={[readable, { paddingBottom: insets.bottom + 32 }]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void reload(true)} tintColor={c.primary} />}
        ListHeaderComponent={
          failed ? (
            <LoadFailed what="السيرفر" onRetry={() => void reload()} />
          ) : !data ? (
            <ListSkeleton />
          ) : (
            <View>
              <T className="px-margin pt-inset text-muted-foreground">
                {data.members} عضو{role ? ` · دورك: ${role}` : ""}
              </T>
              <SectionTitle>القنوات النصية</SectionTitle>
            </View>
          )
        }
        renderItem={({ item }) => (
          <Row
            title={item.name}
            leading={
              <View className="h-[44px] w-[44px] items-center justify-center rounded-control bg-secondary">
                <Icon name="hash" size={20} color={c.mutedForeground} />
              </View>
            }
            onPress={() => router.push({ pathname: "/chat/[kind]/[id]", params: { kind: "channel", id: item.id, name: item.name } })}
          />
        )}
        ListEmptyComponent={
          data ? (
            <T center className="px-margin pt-inset text-muted-foreground">
              لا توجد قنوات نصية في هذا السيرفر.
            </T>
          ) : undefined
        }
        ListFooterComponent={
          data && data.voice > 0 ? (
            <T className="px-margin pt-group text-[13px] leading-[20px] text-muted-foreground">
              في هذا السيرفر {data.voice} قناة صوتية. القنوات الصوتية تُفتح من الموقع حاليًا.
            </T>
          ) : undefined
        }
      />
    </>
  );
}

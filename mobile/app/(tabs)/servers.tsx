import { router } from "expo-router";
import { useState } from "react";
import { FlatList, KeyboardAvoidingView, Platform, RefreshControl, View } from "react-native";

import { Avatar, Field, IconBtn, ListSkeleton, LoadFailed, Notice, Row, ScreenTitle, SectionTitle, T, useTabEdges } from "@/components/nexus/ui";
import { readable } from "@/lib/layout";
import { fetchServers, joinServer } from "@/lib/nexus/data";
import { arError, inviteCodeFromInput } from "@/lib/nexus/rules";
import { useLoad } from "@/lib/nexus/useLoad";
import { useThemeColors } from "@/lib/theme";

export default function ServersScreen() {
  const c = useThemeColors();
  const edges = useTabEdges();
  const [invite, setInvite] = useState("");
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState("");
  const { data, failed, refreshing, reload } = useLoad(fetchServers, []);

  async function join() {
    setError("");
    const code = inviteCodeFromInput(invite);
    if (!code) return setError("الصق رابط الدعوة أو رمزها.");
    setJoining(true);
    try {
      const serverId = await joinServer(code);
      setInvite("");
      await reload();
      router.push({ pathname: "/server/[id]", params: { id: serverId } });
    } catch (e) {
      setError(arError(e));
    } finally {
      setJoining(false);
    }
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : "height"}>
      <FlatList
        className="flex-1 bg-background"
        data={data ?? []}
        keyExtractor={(s) => s.id}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[readable, edges]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void reload(true)} tintColor={c.primary} />}
        ListHeaderComponent={
          <View>
            <ScreenTitle>السيرفرات</ScreenTitle>
            <View className="gap-stack px-margin">
              <View className="flex-row items-end gap-stack">
                <View className="flex-1">
                  <Field
                    label="انضم بدعوة"
                    value={invite}
                    onChangeText={setInvite}
                    placeholder="رابط الدعوة أو رمزها"
                    autoCapitalize="none"
                    autoCorrect={false}
                    returnKeyType="join"
                    onSubmitEditing={() => void join()}
                  />
                </View>
                <IconBtn icon="add" tone="primary" label="انضمام إلى السيرفر" disabled={joining || !invite.trim()} onPress={() => void join()} />
              </View>
              <Notice text={error} tone="error" />
            </View>
            {failed ? <LoadFailed what="السيرفرات" onRetry={() => void reload()} /> : !data ? <ListSkeleton /> : undefined}
            {data?.length ? <SectionTitle>سيرفراتك</SectionTitle> : undefined}
          </View>
        }
        renderItem={({ item }) => (
          <Row
            title={item.name}
            leading={<Avatar name={item.name} color={item.color} />}
            onPress={() => router.push({ pathname: "/server/[id]", params: { id: item.id, name: item.name } })}
          />
        )}
        ListEmptyComponent={
          data ? (
            <T center className="px-margin pt-group text-muted-foreground">
              لست عضوًا في أي سيرفر بعد. الصق دعوة وصلتك في الأعلى للانضمام.
            </T>
          ) : undefined
        }
      />
    </KeyboardAvoidingView>
  );
}

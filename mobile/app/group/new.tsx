import { router } from "expo-router";
import { useState } from "react";
import { FlatList, KeyboardAvoidingView, Platform, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Avatar, Btn, Field, Icon, ListSkeleton, LoadFailed, Notice, Row, SectionTitle, T } from "@/components/nexus/ui";
import { readable } from "@/lib/layout";
import { createGroup, fetchFriends } from "@/lib/nexus/data";
import { arError, MAX_GROUP_FRIENDS } from "@/lib/nexus/rules";
import { useMe } from "@/lib/nexus/session";
import { useLoad } from "@/lib/nexus/useLoad";
import { useThemeColors } from "@/lib/theme";

export default function NewGroupScreen() {
  const me = useMe();
  const c = useThemeColors();
  const insets = useSafeAreaInsets();
  const [name, setName] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { data, failed, reload } = useLoad(async () => (await fetchFriends(me)).friends.map((f) => f.profile), [me]);

  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const tooMany = picked.length > MAX_GROUP_FRIENDS;

  async function create() {
    setError("");
    setBusy(true);
    try {
      await createGroup(name.trim(), picked);
      router.back();
    } catch (e) {
      setError(arError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : "height"}>
      <FlatList
        className="flex-1 bg-background"
        data={data ?? []}
        keyExtractor={(p) => p.id}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[readable, { paddingBottom: 24 }]}
        ListHeaderComponent={
          <View>
            <View className="px-margin pt-inset">
              <Field label="اسم القروب" value={name} onChangeText={setName} maxLength={40} placeholder="مثال: شلة الجمعة" />
            </View>
            <SectionTitle>{`اختر الأصدقاء (حتى ${MAX_GROUP_FRIENDS})`}</SectionTitle>
            {failed ? <LoadFailed what="أصدقائك" onRetry={() => void reload()} /> : !data ? <ListSkeleton rows={4} /> : undefined}
          </View>
        }
        renderItem={({ item }) => {
          const on = picked.includes(item.id);
          return (
            <Row
              title={item.display_name}
              subtitle={`@${item.username}`}
              leading={<Avatar name={item.display_name} path={item.avatar_url} />}
              trailing={
                <View
                  accessibilityLabel={on ? "مختار" : "غير مختار"}
                  className={on ? "h-[28px] w-[28px] items-center justify-center rounded-full bg-primary" : "h-[28px] w-[28px] rounded-full bg-secondary"}
                >
                  {on ? <Icon name="check" size={16} color={c.primaryForeground} /> : null}
                </View>
              }
              onPress={() => toggle(item.id)}
            />
          );
        }}
        ListEmptyComponent={
          data ? (
            <T center className="px-margin pt-inset text-muted-foreground">
              أضف أصدقاء أولًا من تبويب الأصدقاء، ثم أنشئ القروب.
            </T>
          ) : undefined
        }
      />
      <View className="gap-stack bg-background px-margin pt-stack" style={{ paddingBottom: insets.bottom + 12 }}>
        <Notice text={tooMany ? `القروب يتسع لـ ${MAX_GROUP_FRIENDS} أصدقاء معك كحد أقصى.` : error} tone="error" />
        <Btn label="إنشاء القروب" busy={busy} disabled={!name.trim() || picked.length === 0 || tooMany} onPress={() => void create()} />
      </View>
    </KeyboardAvoidingView>
  );
}

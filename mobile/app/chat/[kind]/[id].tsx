import * as ImagePicker from "expo-image-picker";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { FlatList, KeyboardAvoidingView, Platform, Pressable, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { HeaderActions } from "@/components/native";
import { MessageAttachment } from "@/components/nexus/attachments";
import { Avatar, Btn, FONT, Icon, IconBtn, LoadFailed, T, type IconName } from "@/components/nexus/ui";
import { useToast } from "@/components/ui/Toast";
import { READABLE_WIDTH } from "@/lib/layout";
import {
  blockUser,
  deleteMessage,
  fetchBotNames,
  fetchChannel,
  fetchGroup,
  fetchGroupPeople,
  fetchMessages,
  fetchMyRole,
  fetchProfile,
  fetchProfiles,
  isPremium,
  joinServer,
  sendMessage,
  uploadFile,
  type Attachment,
  type ChatMessage,
  type ChatTarget,
} from "@/lib/nexus/data";
import { DocumentPicker } from "@/lib/nexus/pickers";
import { arError, canModerate, FREE_CLIP_SECONDS, MAX_FILE_BYTES, parseInviteCode } from "@/lib/nexus/rules";
import { useMe } from "@/lib/nexus/session";
import { supabase } from "@/lib/nexus/supabase";
import { useLoad } from "@/lib/nexus/useLoad";
import { useThemeColors } from "@/lib/theme";
import { cn } from "@/lib/utils";

type Who = { name: string; avatar?: string | null; color?: string; bot?: boolean };
type Chat = { title: string; people: Map<string, Who>; bots: Map<string, Who>; members: string; moderator: boolean; missing: boolean; messages: ChatMessage[] };

async function loadChat(me: string, target: ChatTarget): Promise<Chat> {
  const messages = await fetchMessages(me, target);
  const people = new Map<string, Who>();
  const bots = new Map<string, Who>();
  let title = "";
  let members = "";
  let moderator = false;
  let missing = false;
  if (target.kind === "dm") {
    const other = await fetchProfile(target.id);
    missing = !other;
    title = other?.display_name ?? "";
    if (other) people.set(other.id, { name: other.display_name, avatar: other.avatar_url });
  } else if (target.kind === "channel") {
    const channel = await fetchChannel(target.id);
    missing = !channel;
    title = channel ? `# ${channel.name}` : "";
    if (channel) moderator = canModerate(await fetchMyRole(channel.server_id, me));
    const senders = messages.flatMap((m) => (m.senderId ? [m.senderId] : []));
    for (const p of await fetchProfiles(senders)) people.set(p.id, { name: p.display_name, avatar: p.avatar_url });
    for (const [id, b] of await fetchBotNames(messages.flatMap((m) => (m.botId ? [m.botId] : [])))) bots.set(id, { name: b.name, color: b.color, bot: true });
  } else {
    const [group, list] = await Promise.all([fetchGroup(target.id), fetchGroupPeople(target.id)]);
    missing = !group;
    title = group?.name ?? "";
    for (const p of list) people.set(p.id, { name: p.display_name, avatar: p.avatar_url ?? null });
    members = list.map((p) => p.display_name).join("، ");
  }
  return { title, people, bots, members, moderator, missing, messages };
}

const clock = (iso: string) => new Date(iso).toLocaleTimeString("ar-SA", { hour: "2-digit", minute: "2-digit" });

export default function ChatScreen() {
  const params = useLocalSearchParams<{ kind: string; id: string; name?: string }>();
  const me = useMe();
  const c = useThemeColors();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const target = useMemo<ChatTarget>(
    () => ({ kind: params.kind === "channel" ? "channel" : params.kind === "group" ? "group" : "dm", id: params.id }),
    [params.kind, params.id],
  );
  const { data, failed, reload, setData } = useLoad(() => loadChat(me, target), [me, target]);
  const [draft, setDraft] = useState("");
  const [picking, setPicking] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [askBlock, setAskBlock] = useState(false);

  useEffect(() => {
    const refresh = () => void reload();
    let channel = supabase.channel(`chat-${target.kind}-${target.id}-${Math.random().toString(36).slice(2)}`);
    if (target.kind === "group") {
      channel = channel.on("postgres_changes", { event: "INSERT", schema: "public", table: "group_messages", filter: `group_id=eq.${target.id}` }, refresh);
    } else {
      const filter = target.kind === "channel" ? `channel_id=eq.${target.id}` : `recipient_id=eq.${me}`;
      channel = channel
        .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages", filter }, refresh)
        .on("postgres_changes", { event: "DELETE", schema: "public", table: "messages" }, refresh);
    }
    channel.subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [me, target, reload]);

  async function sendText() {
    const content = draft.trim();
    if (!content || !data) return;
    // The message shows at once and is confirmed by the reload that follows.
    const pending: ChatMessage = { id: `pending-${Date.now()}`, senderId: me, botId: null, content, createdAt: new Date().toISOString(), attachmentPath: null, attachmentType: null, attachmentName: null };
    setDraft("");
    setData({ ...data, messages: [pending, ...data.messages] });
    try {
      await sendMessage(me, target, content);
    } catch (e) {
      setDraft(content);
      toast.show({ message: target.kind === "dm" ? "تعذر الإرسال. الرسائل الخاصة متاحة بين الأصدقاء فقط." : arError(e) });
    }
    await reload();
  }

  async function sendAttachment(file: { uri: string; name: string; mime: string; size?: number }, type: Attachment["type"], seconds?: number) {
    if ((file.size ?? 0) > MAX_FILE_BYTES) return toast.show({ message: "الحد الأقصى لحجم الملف 20 ميجابايت." });
    setUploading(true);
    try {
      const path = await uploadFile("attachments", me, file);
      await sendMessage(me, target, "", { path, type, name: file.name.slice(0, 120), ...(seconds === undefined ? {} : { seconds }) });
    } catch (e) {
      toast.show({ message: `تعذر إرسال المرفق: ${arError(e)}` });
    } finally {
      setUploading(false);
    }
    await reload();
  }

  async function pickMedia(kind: "images" | "videos") {
    setPicking(false);
    const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: [kind], quality: 0.85 });
    const asset = picked.assets?.[0];
    if (picked.canceled || !asset) return;
    const file = { uri: asset.uri, name: asset.fileName ?? (kind === "images" ? "image.jpg" : "video.mp4"), mime: asset.mimeType ?? (kind === "images" ? "image/jpeg" : "video/mp4"), ...(asset.fileSize ? { size: asset.fileSize } : {}) };
    if (kind === "images") return sendAttachment(file, "image");
    if (!asset.duration) return toast.show({ message: "تعذر قراءة مدة المقطع. جرّب مقطعًا آخر." });
    const seconds = Math.round(asset.duration / 100) / 10;
    if (seconds > FREE_CLIP_SECONDS && !(await isPremium(me))) {
      return toast.show({ message: "المقاطع الأطول من 5 ثوانٍ متاحة لحسابات بريميوم فقط." });
    }
    return sendAttachment(file, "video", seconds);
  }

  async function pickFile() {
    setPicking(false);
    if (!DocumentPicker) return toast.show({ message: "إرسال الملفات غير متاح في هذه النسخة من التطبيق." });
    const picked = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true, multiple: false });
    const asset = picked.assets?.[0];
    if (picked.canceled || !asset) return;
    const mime = asset.mimeType ?? "application/octet-stream";
    return sendAttachment({ uri: asset.uri, name: asset.name, mime, ...(asset.size ? { size: asset.size } : {}) }, mime.startsWith("image/") ? "image" : "file");
  }

  async function remove(id: string) {
    setSelected(null);
    try {
      await deleteMessage(id);
    } catch (e) {
      toast.show({ message: arError(e) });
    }
    await reload();
  }

  async function join(code: string) {
    try {
      const serverId = await joinServer(code);
      router.push({ pathname: "/server/[id]", params: { id: serverId } });
    } catch (e) {
      toast.show({ message: arError(e) });
    }
  }

  async function block() {
    try {
      await blockUser(me, target.id);
      toast.show({ message: "تم الحظر" });
      router.back();
    } catch (e) {
      toast.show({ message: arError(e) });
      setAskBlock(false);
    }
  }

  const title = data?.title || params.name || "محادثة";
  const showNames = target.kind !== "dm";
  const attachOptions: { icon: IconName; label: string; run: () => void }[] = [
    { icon: "image", label: "صورة", run: () => void pickMedia("images") },
    { icon: "video", label: "فيديو", run: () => void pickMedia("videos") },
    { icon: "file", label: "ملف", run: () => void pickFile() },
  ];

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : "height"} keyboardVerticalOffset={Platform.OS === "ios" ? 90 : 0}>
      <Stack.Screen options={{ title }} />
      {target.kind === "dm" && data && !data.missing ? (
        <HeaderActions actions={[{ icon: "nosign", android: "block", label: "حظر", onPress: () => setAskBlock(true) }]} />
      ) : null}
      <View className="flex-1 bg-background">
        {failed ? (
          <LoadFailed what="المحادثة" onRetry={() => void reload()} />
        ) : data?.missing ? (
          <T center className="px-margin pt-group text-muted-foreground">
            هذه المحادثة غير متاحة لحسابك.
          </T>
        ) : (
          <FlatList
            inverted
            className="flex-1"
            data={data?.messages ?? []}
            keyExtractor={(m) => m.id}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ paddingVertical: 12, gap: 8, width: "100%", maxWidth: READABLE_WIDTH, alignSelf: "center" }}
            ListFooterComponent={
              data?.members ? (
                <T center className="px-margin pb-item text-[13px] leading-[20px] text-muted-foreground">
                  الأعضاء: {data.members}
                </T>
              ) : undefined
            }
            ListEmptyComponent={
              data ? (
                // An inverted list draws its empty state upside down, so it is turned back.
                <View style={{ transform: [{ scaleY: -1 }] }} className="items-center px-margin pt-group">
                  <T weight="semibold" center>
                    ابدأ محادثة جديدة
                  </T>
                  <T center className="text-muted-foreground">
                    رسائلك ستظهر هنا.
                  </T>
                </View>
              ) : undefined
            }
            renderItem={({ item: m }) => {
              const mine = m.senderId === me;
              const who: Who = (m.botId ? data?.bots.get(m.botId) : m.senderId ? data?.people.get(m.senderId) : undefined) ?? {
                name: m.botId ? "بوت" : target.kind === "group" ? "عضو سابق" : "عضو",
              };
              const pending = m.id.startsWith("pending-");
              const canDelete = !pending && target.kind !== "group" && (mine || (target.kind === "channel" && !!data?.moderator));
              const invite = !mine && !m.botId ? parseInviteCode(m.content) : null;
              return (
                <View className={cn("max-w-[86%] flex-row items-end gap-stack px-margin", mine ? "self-end" : "self-start", pending && "opacity-60")}>
                  {showNames && !mine ? <Avatar name={who.name} path={who.avatar ?? null} size={32} {...(who.color ? { color: who.color } : {})} /> : null}
                  <View className="flex-shrink gap-inline">
                    <Pressable
                      accessibilityLabel={`${mine ? "أنت" : who.name}: ${m.content || "مرفق"}`}
                      accessibilityHint={canDelete ? "اضغط مطولًا لإظهار خيار الحذف" : undefined}
                      onLongPress={canDelete ? () => setSelected(selected === m.id ? null : m.id) : undefined}
                      className={cn("gap-inline rounded-card px-item py-stack", mine ? "bg-primary/30" : "bg-card")}
                    >
                      {showNames && !mine ? (
                        <View className="flex-row items-center gap-stack">
                          <T weight="semibold" className="text-[13px] leading-[20px] text-[#c9c1ff]">
                            {who.name}
                          </T>
                          {who.bot ? (
                            <T weight="medium" className="rounded-full bg-success/20 px-stack text-[11px] leading-[18px] text-success">
                              بوت
                            </T>
                          ) : null}
                        </View>
                      ) : null}
                      {m.content ? <T selectable>{m.content}</T> : null}
                      <MessageAttachment message={m} />
                      <T className="text-[11px] leading-[16px] text-muted-foreground">{pending ? "جارٍ الإرسال…" : clock(m.createdAt)}</T>
                    </Pressable>
                    {invite ? <Btn label="انضم إلى السيرفر" icon="personAdd" variant="quiet" className="min-h-[44px]" onPress={() => void join(invite)} /> : null}
                    {selected === m.id ? <Btn label="حذف الرسالة" icon="trash" variant="danger" className="min-h-[44px]" onPress={() => void remove(m.id)} /> : null}
                  </View>
                </View>
              );
            }}
          />
        )}

        {askBlock ? (
          <View className="gap-stack bg-card px-margin py-item">
            <T>حظر {title}؟ ستنتهي الصداقة ولن تصلك رسائله.</T>
            <View className="flex-row gap-stack">
              <Btn label="حظر" variant="danger" className="flex-1" onPress={() => void block()} />
              <Btn label="إلغاء" variant="quiet" className="flex-1" onPress={() => setAskBlock(false)} />
            </View>
          </View>
        ) : null}

        {data && !data.missing ? (
          <View className="gap-stack bg-background px-item pt-stack" style={{ paddingBottom: insets.bottom + 8 }}>
            {uploading ? <T className="px-stack text-[13px] leading-[20px] text-muted-foreground">جارٍ رفع المرفق…</T> : null}
            {picking ? (
              <View className="flex-row gap-stack">
                {attachOptions.map((o) => (
                  <Pressable key={o.label} accessibilityRole="button" onPress={o.run} className="min-h-[52px] flex-1 flex-row items-center justify-center gap-stack rounded-control bg-secondary active:opacity-70">
                    <Icon name={o.icon} size={18} color={c.foreground} />
                    <T weight="medium">{o.label}</T>
                  </Pressable>
                ))}
              </View>
            ) : null}
            <View className="flex-row items-end gap-stack">
              {target.kind === "group" ? null : (
                <IconBtn icon={picking ? "close" : "attach"} label={picking ? "إغلاق خيارات الإرفاق" : "إرفاق صورة أو فيديو أو ملف"} disabled={uploading} onPress={() => setPicking(!picking)} />
              )}
              <TextInput
                accessibilityLabel="اكتب رسالة"
                value={draft}
                onChangeText={setDraft}
                maxLength={4000}
                multiline
                placeholder="اكتب رسالة..."
                placeholderTextColor={c.mutedForeground}
                className="max-h-[120px] min-h-[44px] flex-1 rounded-card bg-input px-inset py-stack text-[15px] text-foreground"
                style={{ fontFamily: FONT.regular, textAlign: "right" }}
              />
              <IconBtn icon="send" tone="primary" label="إرسال" disabled={!draft.trim()} onPress={() => void sendText()} />
            </View>
          </View>
        ) : null}
      </View>
    </KeyboardAvoidingView>
  );
}

import { Image } from "expo-image";
import { useVideoPlayer, VideoView } from "expo-video";
import { useState } from "react";
import { Linking, Pressable, View } from "react-native";

import type { ChatMessage } from "@/lib/nexus/data";
import { useThemeColors } from "@/lib/theme";

import { Icon, T, useSignedUrl } from "./ui";

const open = (url: string) => void Linking.openURL(url).catch(() => undefined);

function Player({ url }: { url: string }) {
  const player = useVideoPlayer(url, (p) => {
    p.loop = false;
    p.play();
  });
  return <VideoView player={player} nativeControls contentFit="contain" style={{ width: 232, height: 174 }} />;
}

/** The picture, clip or file a message carries. Files are private, so each opens through a short-lived link. */
export function MessageAttachment({ message }: { message: ChatMessage }) {
  const c = useThemeColors();
  const url = useSignedUrl("attachments", message.attachmentPath);
  const [playing, setPlaying] = useState(false);
  if (!message.attachmentPath) return null;
  const name = message.attachmentName ?? "ملف";
  if (!url) return <T className="text-[13px] leading-[20px] text-muted-foreground">جارٍ تحميل المرفق…</T>;

  if (message.attachmentType === "image") {
    return (
      <Pressable accessibilityRole="imagebutton" accessibilityLabel={`فتح الصورة ${name}`} onPress={() => open(url)} className="overflow-hidden rounded-control active:opacity-80">
        <Image source={{ uri: url }} style={{ width: 232, height: 232 }} contentFit="cover" transition={200} />
      </Pressable>
    );
  }
  if (message.attachmentType === "video") {
    return (
      <View className="overflow-hidden rounded-control bg-background" style={{ width: 232, height: 174 }}>
        {playing ? (
          <Player url={url} />
        ) : (
          <Pressable accessibilityRole="button" accessibilityLabel="تشغيل المقطع" onPress={() => setPlaying(true)} className="flex-1 items-center justify-center gap-stack active:opacity-70">
            <View className="h-[52px] w-[52px] items-center justify-center rounded-full bg-primary">
              <Icon name="play" size={24} color={c.primaryForeground} />
            </View>
            <T center className="text-[13px] leading-[20px] text-muted-foreground">
              مقطع فيديو
            </T>
          </Pressable>
        )}
      </View>
    );
  }
  const audio = message.attachmentType === "audio";
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`فتح ${audio ? "الرسالة الصوتية" : name}`}
      onPress={() => open(url)}
      className="min-h-[44px] flex-row items-center gap-stack rounded-control bg-background/40 px-item py-stack active:opacity-70"
    >
      <Icon name={audio ? "audio" : "file"} size={20} color={c.foreground} />
      <T weight="medium" className="flex-shrink" numberOfLines={1}>
        {audio ? "رسالة صوتية" : name}
      </T>
    </Pressable>
  );
}

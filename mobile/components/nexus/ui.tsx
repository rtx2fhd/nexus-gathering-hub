import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { SymbolView, type AndroidSymbol, type SFSymbol } from "expo-symbols";
import { useEffect, useState, type ReactNode, type Ref } from "react";
import {
  ActivityIndicator,
  Platform,
  Pressable,
  Text,
  TextInput,
  View,
  type ColorValue,
  type TextInputInstance,
  type TextInputProps,
  type TextProps,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useTabBarClearance } from "@/components/floating-tab-bar";
import { signedUrl, type Bucket } from "@/lib/nexus/data";
import { useThemeColors } from "@/lib/theme";
import { cn } from "@/lib/utils";

// IBM Plex Sans Arabic for everything people read, Space Grotesk for the NEXUS and studio wordmarks: the website's faces.
export const FONT = {
  regular: "IBMPlexSansArabic_400Regular",
  medium: "IBMPlexSansArabic_500Medium",
  semibold: "IBMPlexSansArabic_600SemiBold",
  bold: "IBMPlexSansArabic_700Bold",
  display: "SpaceGrotesk_700Bold",
} as const;

// The brand mark's own colours, as in public/favicon.svg and the Fahad Studio logo.
const BRAND = { from: "#9c83ff", to: "#5362c9", studioPaper: "#f5f5f3", studioInk: "#1c1e1c", studioSquare: "#262926", studioGrey: "#6f6f6c" } as const;

type TProps = TextProps & { weight?: keyof typeof FONT; center?: boolean; className?: string };
/** All app text. Arabic reads from the right, so text is right-aligned unless `center` is set. */
export function T({ weight = "regular", center, className, style, ...props }: TProps) {
  return (
    <Text
      className={cn("text-[15px] leading-[23px] text-foreground", className)}
      style={[{ fontFamily: FONT[weight], textAlign: center ? "center" : "right" }, style]}
      {...props}
    />
  );
}

const ICONS = {
  add: ["plus", "add"],
  send: ["paperplane.fill", "send"],
  attach: ["paperclip", "attach_file"],
  image: ["photo", "image"],
  video: ["video", "videocam"],
  file: ["doc", "description"],
  check: ["checkmark", "check"],
  close: ["xmark", "close"],
  block: ["nosign", "block"],
  unblock: ["lock.open", "lock_open"],
  trash: ["trash", "delete"],
  logout: ["rectangle.portrait.and.arrow.right", "logout"],
  camera: ["camera", "photo_camera"],
  hash: ["number", "tag"],
  play: ["play.fill", "play_arrow"],
  personAdd: ["person.badge.plus", "person_add"],
  personRemove: ["person.badge.minus", "person_remove"],
  group: ["person.3", "groups"],
  audio: ["waveform", "graphic_eq"],
} as const satisfies Record<string, readonly [SFSymbol, AndroidSymbol]>;
export type IconName = keyof typeof ICONS;

export function Icon({ name, size = 22, color }: { name: IconName; size?: number; color: ColorValue }) {
  const [ios, android] = ICONS[name];
  return <SymbolView name={{ ios, android, web: android }} size={size} tintColor={color} />;
}

type IconBtnProps = { icon: IconName; label: string; onPress: () => void; tone?: "plain" | "primary" | "danger" | "success"; disabled?: boolean };
export function IconBtn({ icon, label, onPress, tone = "plain", disabled }: IconBtnProps) {
  const c = useThemeColors();
  const color = tone === "primary" ? c.primaryForeground : tone === "danger" ? c.destructive : tone === "success" ? c.success : c.mutedForeground;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      className={cn(
        "h-[44px] w-[44px] items-center justify-center rounded-full active:opacity-60",
        tone === "primary" ? "bg-primary" : "bg-secondary",
        disabled && "opacity-40",
      )}
    >
      <Icon name={icon} size={20} color={color} />
    </Pressable>
  );
}

type BtnProps = { label: string; onPress: () => void; variant?: "primary" | "quiet" | "danger"; busy?: boolean; disabled?: boolean; icon?: IconName; className?: string };
export function Btn({ label, onPress, variant = "primary", busy, disabled, icon, className }: BtnProps) {
  const c = useThemeColors();
  const ink = variant === "primary" ? c.primaryForeground : variant === "danger" ? c.destructive : c.foreground;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled || !!busy, busy: !!busy }}
      disabled={disabled || busy}
      onPress={onPress}
      className={cn(
        "min-h-[52px] flex-row items-center justify-center gap-stack rounded-control px-inset active:opacity-80",
        variant === "primary" ? "bg-primary" : "bg-secondary",
        disabled && "opacity-40",
        className,
      )}
    >
      {busy ? <ActivityIndicator color={ink} /> : icon ? <Icon name={icon} size={18} color={ink} /> : null}
      <T weight="semibold" center style={{ color: ink }}>
        {label}
      </T>
    </Pressable>
  );
}

/** A text link inside a sentence or under a form. */
export function LinkBtn({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} className="min-h-[44px] items-center justify-center px-inset active:opacity-60">
      <T weight="medium" center className="text-primary">
        {label}
      </T>
    </Pressable>
  );
}

type FieldProps = TextInputProps & { label?: string; hint?: ReactNode; ref?: Ref<TextInputInstance> };
export function Field({ label, hint, style, ref, ...props }: FieldProps) {
  const c = useThemeColors();
  return (
    <View className="gap-inline">
      {label ? (
        <T weight="medium" className="text-[13px] leading-[20px] text-muted-foreground">
          {label}
        </T>
      ) : null}
      <TextInput
        ref={ref}
        accessibilityLabel={label}
        placeholderTextColor={c.mutedForeground}
        className="min-h-[48px] rounded-control bg-input px-inset py-item text-[15px] text-foreground"
        style={[{ fontFamily: FONT.regular, textAlign: "right" }, style]}
        {...props}
      />
      {hint}
    </View>
  );
}

export function Notice({ text, tone }: { text: string; tone: "error" | "ok" }) {
  if (!text) return null;
  return (
    <View accessibilityRole="alert" className={cn("rounded-control px-inset py-item", tone === "error" ? "bg-destructive/15" : "bg-success/15")}>
      <T className={tone === "error" ? "text-[#ff9db0]" : "text-success"}>{text}</T>
    </View>
  );
}

export function useSignedUrl(bucket: Bucket, path: string | null | undefined) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    setUrl(null);
    if (path) void signedUrl(bucket, path).then((u) => live && setUrl(u));
    return () => {
      live = false;
    };
  }, [bucket, path]);
  return path ? url : null;
}

type AvatarProps = { name: string; path?: string | null; size?: number; color?: string; online?: boolean };
export function Avatar({ name, path, size = 44, color, online }: AvatarProps) {
  const c = useThemeColors();
  const url = useSignedUrl("avatars", path);
  return (
    <View style={{ width: size, height: size }}>
      <View
        className="items-center justify-center overflow-hidden rounded-full bg-primary/25"
        style={[{ width: size, height: size }, color ? { backgroundColor: color } : null]}
      >
        {url ? (
          <Image source={{ uri: url }} style={{ width: size, height: size }} contentFit="cover" transition={200} accessibilityLabel={name} />
        ) : (
          <T weight="bold" center style={{ fontSize: size * 0.4, lineHeight: size * 0.62 }}>
            {(name.trim()[0] ?? "?").toUpperCase()}
          </T>
        )}
      </View>
      {online ? (
        <View
          accessibilityLabel="متصل الآن"
          className="absolute bottom-0 rounded-full bg-success"
          style={{ width: 12, height: 12, end: 0, borderWidth: 2, borderColor: c.background }}
        />
      ) : null}
    </View>
  );
}

/** The NEXUS mark: the gradient tile with its N, as in the favicon. */
export function NexusMark({ size = 44 }: { size?: number }) {
  return (
    <LinearGradient
      colors={[BRAND.from, BRAND.to]}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={{ width: size, height: size, borderRadius: size * 0.28, alignItems: "center", justifyContent: "center" }}
    >
      <Text style={{ fontFamily: FONT.display, fontSize: size * 0.52, lineHeight: size * 0.7, color: "#ffffff" }}>N</Text>
    </LinearGradient>
  );
}

/** Fahad Studio maker's mark, drawn to match the studio logo (dark square "F" + wordmark). */
export function StudioMark() {
  return (
    <View
      accessibilityLabel="Fahad Studio"
      accessible
      style={{ direction: "ltr", flexDirection: "row", alignItems: "center", alignSelf: "center", gap: 9, backgroundColor: BRAND.studioPaper, borderRadius: 11, paddingVertical: 6, paddingLeft: 7, paddingRight: 12 }}
    >
      <View style={{ width: 24, height: 24, borderRadius: 8, backgroundColor: BRAND.studioSquare, alignItems: "center", justifyContent: "center" }}>
        <Text style={{ fontFamily: FONT.display, fontSize: 13, lineHeight: 18, color: "#ffffff" }}>F</Text>
      </View>
      <Text style={{ fontFamily: FONT.display, fontSize: 11, lineHeight: 16, letterSpacing: 2, color: BRAND.studioGrey }}>
        <Text style={{ color: BRAND.studioInk }}>FAHAD</Text> STUDIO
      </Text>
    </View>
  );
}

/** Rows in the shape of a list, shown while it loads. */
export function ListSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <View accessibilityLabel="جارٍ التحميل" className="gap-inset px-margin pt-inset">
      {Array.from({ length: rows }, (_, i) => (
        <View key={i} className="flex-row items-center gap-item">
          <View className="h-[44px] w-[44px] rounded-full bg-muted" />
          <View className="flex-1 gap-stack">
            <View className="h-[12px] w-2/3 rounded-full bg-muted" />
            <View className="h-[10px] w-1/3 rounded-full bg-muted" />
          </View>
        </View>
      ))}
    </View>
  );
}

export function LoadFailed({ what, onRetry }: { what: string; onRetry: () => void }) {
  return (
    <View className="items-center gap-item px-margin pt-group">
      <T center className="text-muted-foreground">
        تعذر تحميل {what}. تحقق من الاتصال ثم أعد المحاولة.
      </T>
      <Btn label="إعادة المحاولة" variant="quiet" onPress={onRetry} />
    </View>
  );
}

export function SectionTitle({ children }: { children: string }) {
  return (
    <T weight="semibold" accessibilityRole="header" className="px-margin pb-stack pt-group text-[13px] leading-[20px] text-muted-foreground">
      {children}
    </T>
  );
}

/** The large title at the top of a tab. */
export function ScreenTitle({ children }: { children: string }) {
  return (
    <T weight="bold" accessibilityRole="header" className="px-margin pb-item pt-inset text-[28px] leading-[40px]">
      {children}
    </T>
  );
}

/** Room a tab screen's list needs at its edges: under the status bar, and above the tab bar where it floats. */
export function useTabEdges() {
  const insets = useSafeAreaInsets();
  const clearance = useTabBarClearance();
  return {
    paddingTop: Platform.OS === "ios" ? 0 : insets.top,
    paddingBottom: (Platform.OS === "web" ? clearance : 0) + 32,
  };
}

type RowProps = { title: string; subtitle?: string; leading: ReactNode; trailing?: ReactNode; onPress?: () => void };
/** One person, group, server or channel. The whole row is the target when it opens something. */
export function Row({ title, subtitle, leading, trailing, onPress }: RowProps) {
  const body = (
    <>
      {leading}
      <View className="flex-1">
        <T weight="semibold" numberOfLines={1}>
          {title}
        </T>
        {subtitle ? (
          <T numberOfLines={1} className="text-[13px] leading-[20px] text-muted-foreground">
            {subtitle}
          </T>
        ) : null}
      </View>
      {trailing}
    </>
  );
  const layout = "min-h-[64px] flex-row items-center gap-item px-margin py-stack";
  return onPress ? (
    <Pressable accessibilityRole="button" onPress={onPress} className={cn(layout, "active:bg-secondary")}>
      {body}
    </Pressable>
  ) : (
    <View className={layout}>{body}</View>
  );
}

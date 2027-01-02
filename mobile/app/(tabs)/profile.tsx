import { Image } from "expo-image";
import * as ImagePicker from "expo-image-picker";
import { useEffect, useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, View } from "react-native";

import { Avatar, Btn, Field, Icon, ListSkeleton, LoadFailed, Notice, ScreenTitle, StudioMark, T, useSignedUrl, useTabEdges } from "@/components/nexus/ui";
import { useToast } from "@/components/ui/Toast";
import { readable } from "@/lib/layout";
import { fetchProfile, uploadFile } from "@/lib/nexus/data";
import { arError, MAX_AVATAR_BYTES } from "@/lib/nexus/rules";
import { useMe, useSession } from "@/lib/nexus/session";
import { supabase } from "@/lib/nexus/supabase";
import { useLoad } from "@/lib/nexus/useLoad";
import { useThemeColors } from "@/lib/theme";

export default function ProfileScreen() {
  const me = useMe();
  const email = useSession()?.user.email ?? "";
  const c = useThemeColors();
  const edges = useTabEdges();
  const toast = useToast();
  const { data: profile, failed, reload } = useLoad(() => fetchProfile(me), [me]);
  const [name, setName] = useState("");
  const [bio, setBio] = useState("");
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState<"avatar_url" | "banner_url" | null>(null);
  const [error, setError] = useState("");
  const banner = useSignedUrl("avatars", profile?.banner_url);

  useEffect(() => {
    if (!profile) return;
    setName(profile.display_name);
    setBio(profile.bio);
  }, [profile?.id]);

  async function save() {
    setError("");
    const display = name.trim();
    if (!display) return setError("اكتب اسم العرض.");
    setSaving(true);
    const { error: err } = await supabase.from("profiles").update({ display_name: display, bio: bio.trim() }).eq("id", me);
    setSaving(false);
    if (err) return setError(arError(err));
    toast.show({ message: "حُفظت التعديلات" });
    await reload();
  }

  async function changeImage(field: "avatar_url" | "banner_url") {
    setError("");
    const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 0.85 });
    const asset = picked.assets?.[0];
    if (picked.canceled || !asset) return;
    if ((asset.fileSize ?? 0) > MAX_AVATAR_BYTES) return setError("الحد الأقصى لحجم الصورة 5 ميجابايت.");
    setUploading(field);
    try {
      const old = profile?.[field];
      const path = await uploadFile("avatars", me, { uri: asset.uri, name: asset.fileName ?? "image.jpg", mime: asset.mimeType ?? "image/jpeg" });
      const { error: err } = await supabase.from("profiles").update(field === "avatar_url" ? { avatar_url: path } : { banner_url: path }).eq("id", me);
      if (err) {
        await supabase.storage.from("avatars").remove([path]);
        throw err;
      }
      if (old) void supabase.storage.from("avatars").remove([old]).then(() => undefined);
      toast.show({ message: field === "avatar_url" ? "تم تحديث الصورة الشخصية" : "تم تحديث البانر" });
      await reload();
    } catch (e) {
      setError(arError(e));
    } finally {
      setUploading(null);
    }
  }

  const dirty = !!profile && (name.trim() !== profile.display_name || bio.trim() !== profile.bio);
  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : "height"}>
      <ScrollView className="flex-1 bg-background" keyboardShouldPersistTaps="handled" contentContainerStyle={[readable, edges]}>
        <ScreenTitle>حسابي</ScreenTitle>
        {failed ? (
          <LoadFailed what="ملفك الشخصي" onRetry={() => void reload()} />
        ) : !profile ? (
          <ListSkeleton rows={3} />
        ) : (
          <View className="gap-inset px-margin">
            <View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="تغيير البانر"
                disabled={uploading !== null}
                onPress={() => void changeImage("banner_url")}
                className="h-[132px] overflow-hidden rounded-card bg-secondary active:opacity-80"
              >
                {banner ? <Image source={{ uri: banner }} style={{ width: "100%", height: "100%" }} contentFit="cover" transition={200} /> : null}
                <View className="absolute bottom-stack flex-row items-center gap-inline rounded-full bg-background/70 px-item py-inline" style={{ end: 8 }}>
                  <Icon name="camera" size={14} color={c.foreground} />
                  <T className="text-[13px] leading-[20px]">{uploading === "banner_url" ? "جارٍ الرفع…" : "تغيير البانر"}</T>
                </View>
              </Pressable>
              <View className="-mt-[36px] flex-row items-end gap-item px-inset">
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="تغيير الصورة الشخصية"
                  disabled={uploading !== null}
                  onPress={() => void changeImage("avatar_url")}
                  className="rounded-full border-4 border-background active:opacity-80"
                >
                  <Avatar name={profile.display_name} path={profile.avatar_url} size={84} />
                  <View className="absolute bottom-0 h-[28px] w-[28px] items-center justify-center rounded-full bg-primary" style={{ end: 0 }}>
                    <Icon name="camera" size={14} color={c.primaryForeground} />
                  </View>
                </Pressable>
                <View className="flex-1 pb-inline">
                  <T weight="bold" className="text-[17px] leading-[26px]">
                    {profile.display_name}
                  </T>
                  <T className="text-[13px] leading-[20px] text-muted-foreground">@{profile.username}</T>
                </View>
              </View>
              {uploading === "avatar_url" ? <T className="pt-stack text-[13px] leading-[20px] text-muted-foreground">جارٍ رفع الصورة…</T> : null}
            </View>

            <Field label="اسم العرض" value={name} onChangeText={setName} maxLength={40} />
            <Field label="نبذة عنك" value={bio} onChangeText={setBio} maxLength={300} multiline placeholder="اكتب سطرًا عن نفسك" style={{ minHeight: 96, textAlignVertical: "top" }} />
            <Notice text={error} tone="error" />
            <Btn label="حفظ التعديلات" busy={saving} disabled={!dirty} onPress={() => void save()} />

            <View className="gap-stack pt-group">
              <T className="text-[13px] leading-[20px] text-muted-foreground">مسجّل الدخول بـ {email}</T>
              <Btn label="تسجيل الخروج" variant="danger" icon="logout" onPress={() => void supabase.auth.signOut({ scope: "local" })} />
            </View>
            <View className="pt-inset">
              <StudioMark />
            </View>
          </View>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

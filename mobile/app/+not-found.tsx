import { Link, Stack } from "expo-router";
import { Pressable, View } from "react-native";

import { StudioMark, T } from "@/components/nexus/ui";

export default function NotFoundScreen() {
  return (
    <>
      <Stack.Screen options={{ title: "غير موجودة" }} />
      <View className="flex-1 items-center justify-center gap-inset bg-background p-margin">
        <T weight="bold" center className="text-[22px] leading-[32px]">
          هذه الشاشة غير موجودة
        </T>
        <Link href="/" asChild>
          <Pressable accessibilityRole="link" className="min-h-[44px] min-w-[44px] items-center justify-center px-inset active:opacity-60">
            <T weight="medium" center className="text-primary">
              العودة إلى NEXUS
            </T>
          </Pressable>
        </Link>
        <StudioMark />
      </View>
    </>
  );
}

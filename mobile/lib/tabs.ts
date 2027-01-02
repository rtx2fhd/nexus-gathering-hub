import type { AndroidSymbol, SFSymbol } from "expo-symbols";

import { palette } from "./theme";

// The one list both tab layouts draw from.
export const tabs: {
  name: string;
  title: string;
  sf: { default: SFSymbol; selected: SFSymbol };
  md: AndroidSymbol;
}[] = [
  { name: "index", title: "الأصدقاء", sf: { default: "person.2", selected: "person.2.fill" }, md: "group" },
  {
    name: "chats",
    title: "المحادثات",
    sf: { default: "bubble.left.and.bubble.right", selected: "bubble.left.and.bubble.right.fill" },
    md: "forum",
  },
  { name: "servers", title: "السيرفرات", sf: { default: "square.stack.3d.up", selected: "square.stack.3d.up.fill" }, md: "dns" },
  { name: "profile", title: "حسابي", sf: { default: "person.crop.circle", selected: "person.crop.circle.fill" }, md: "account_circle" },
];

export const accent = palette.dark.primary;
export const accentTint = "#2a2560";

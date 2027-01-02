import "react-native-url-polyfill/auto";

import AsyncStorage from "@react-native-async-storage/async-storage";
import { createClient } from "@supabase/supabase-js";
import * as SecureStore from "expo-secure-store";
import { AppState, Platform } from "react-native";

import type { Database } from "../../../src/integrations/supabase/types";

// The same backend and publishable key as the website's .env. A publishable key is safe in app code;
// a service role key must never be added here.
export const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL ?? "https://tbavpnkqnextyalqweue.supabase.co";
const SUPABASE_KEY = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "sb_publishable_677G53mpv5VpEzCLdMNchw_dVOOmjBd";
/** The published website: verification and password reset links open there. */
export const WEBSITE_URL = "https://nexus-far.lovable.app";

// The phone keeps the session in the encrypted keystore. One entry holds about 2 KB, so the session is split.
const CHUNK = 1800;
const safe = (key: string) => key.replace(/[^\w.-]/g, "_");
const secureStorage = {
  async getItem(key: string) {
    const count = Number((await SecureStore.getItemAsync(`${safe(key)}.n`)) ?? 0);
    if (!count) return null;
    let value = "";
    for (let i = 0; i < count; i++) value += (await SecureStore.getItemAsync(`${safe(key)}.${i}`)) ?? "";
    return value;
  },
  async setItem(key: string, value: string) {
    const before = Number((await SecureStore.getItemAsync(`${safe(key)}.n`)) ?? 0);
    const count = Math.ceil(value.length / CHUNK);
    for (let i = 0; i < count; i++) {
      await SecureStore.setItemAsync(`${safe(key)}.${i}`, value.slice(i * CHUNK, (i + 1) * CHUNK));
    }
    await SecureStore.setItemAsync(`${safe(key)}.n`, String(count));
    for (let i = count; i < before; i++) await SecureStore.deleteItemAsync(`${safe(key)}.${i}`);
  },
  async removeItem(key: string) {
    const count = Number((await SecureStore.getItemAsync(`${safe(key)}.n`)) ?? 0);
    for (let i = 0; i < count; i++) await SecureStore.deleteItemAsync(`${safe(key)}.${i}`);
    await SecureStore.deleteItemAsync(`${safe(key)}.n`);
  },
};

export const supabase = createClient<Database>(SUPABASE_URL, SUPABASE_KEY, {
  auth: {
    // Quick view runs in a browser, which has no keystore.
    storage: Platform.OS === "web" ? AsyncStorage : secureStorage,
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: false,
  },
});

/** Group chats are newer than the generated types, so their tables and functions are reached untyped. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const loose = supabase as any;

if (Platform.OS !== "web") {
  AppState.addEventListener("change", (state) => {
    if (state === "active") void supabase.auth.startAutoRefresh();
    else void supabase.auth.stopAutoRefresh();
  });
}

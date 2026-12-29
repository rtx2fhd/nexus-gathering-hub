import { EN } from "./en";
import { getPrefs } from "./prefs";

/**
 * Arabic is the source language: the Arabic sentence is the key, `en.ts` holds its English.
 * `{name}` placeholders are filled from `vars`.
 */
export function tr(ar: string, vars?: Record<string, string | number>): string {
  let text = getPrefs().lang === "en" ? (EN[ar] ?? ar) : ar;
  if (vars) for (const [k, v] of Object.entries(vars)) text = text.split(`{${k}}`).join(String(v));
  return text;
}
export const locale = () => (getPrefs().lang === "en" ? "en-US" : "ar-SA");

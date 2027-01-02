import { expect, test } from "bun:test";

import { arError, cleanUsername, inviteCodeFromInput, isValidUsername, parseInviteCode } from "./rules";

test("usernames are 3 to 24 lowercase letters, digits or underscores", () => {
  expect(isValidUsername("ab")).toBe(false);
  expect(isValidUsername("fahad_1")).toBe(true);
  expect(isValidUsername("Fahad")).toBe(false);
  expect(isValidUsername("a".repeat(25))).toBe(false);
  expect(cleanUsername("Fa had!_9")).toBe("fahad_9");
});

test("an invite is read from a link, a message or a bare code", () => {
  expect(parseInviteCode("تعال https://nexus-far.lovable.app/invite/Ab12cd34ef هنا")).toBe("ab12cd34ef");
  expect(inviteCodeFromInput("  ab12cd34ef ")).toBe("ab12cd34ef");
  expect(inviteCodeFromInput("not a code!")).toBe(null);
});

test("backend errors are shown in Arabic", () => {
  expect(arError(new Error("Invalid login credentials"))).toBe("البريد الإلكتروني أو كلمة المرور غير صحيحة.");
  expect(arError({ message: "clip_too_long" })).toBe("المقاطع الأطول من 5 ثوانٍ متاحة لحسابات بريميوم فقط.");
  expect(arError({ message: "server_join_limit" })).toBe("وصلت إلى الحد الأقصى: 20 سيرفرًا.");
  expect(arError(new Error("some unknown english failure"))).toBe("تعذر تنفيذ العملية. حاول مرة أخرى.");
});

import { describe, expect, it } from "vitest";
import { parseInviteCode } from "@/nexus/lib/invites";

describe("invite links", () => {
  it("accepts custom three- and four-character invite codes", () => {
    expect(parseInviteCode("https://example.com/invite/abc")).toBe("abc");
    expect(parseInviteCode("https://example.com/invite/a1b2")).toBe("a1b2");
  });

  it("continues to accept existing long invite codes and rejects codes shorter than three characters", () => {
    expect(parseInviteCode("/invite/0123456789")).toBe("0123456789");
    expect(parseInviteCode("/invite/ab")).toBeNull();
  });
});

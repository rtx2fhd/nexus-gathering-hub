import { describe, expect, it } from "vitest";
import { canKick, canManageServer, canSetRole, dmRoom, isValidUsername } from "@/nexus/lib/rules";

describe("NEXUS rules", () => {
  it("accepts only 3-24 lowercase letters, digits or underscore as a username", () => {
    expect(isValidUsername("raven_7")).toBe(true);
    expect(isValidUsername("ab")).toBe(false);
    expect(isValidUsername("Raven")).toBe(false);
    expect(isValidUsername("has space")).toBe(false);
    expect(isValidUsername("a".repeat(25))).toBe(false);
  });
  it("lets only owners and admins manage a server", () => {
    expect(canManageServer("owner")).toBe(true);
    expect(canManageServer("admin")).toBe(true);
    expect(canManageServer("moderator")).toBe(false);
    expect(canManageServer("member")).toBe(false);
    expect(canManageServer(null)).toBe(false);
  });
  it("lets a role be changed only by someone ranked above the member and the new role", () => {
    expect(canSetRole("owner", "member", "admin")).toBe(true);
    expect(canSetRole("admin", "member", "moderator")).toBe(true);
    expect(canSetRole("admin", "member", "admin")).toBe(false);
    expect(canSetRole("admin", "admin", "member")).toBe(false);
    expect(canSetRole("moderator", "member", "member")).toBe(false);
    expect(canSetRole("owner", "admin", "owner")).toBe(false);
  });
  it("lets moderators and above remove only lower-ranked members", () => {
    expect(canKick("moderator", "member")).toBe(true);
    expect(canKick("moderator", "moderator")).toBe(false);
    expect(canKick("admin", "owner")).toBe(false);
    expect(canKick("member", "member")).toBe(false);
  });
  it("gives both friends the same private call room", () => {
    expect(dmRoom("b", "a")).toBe("dm:a:b");
    expect(dmRoom("a", "b")).toBe(dmRoom("b", "a"));
  });
});

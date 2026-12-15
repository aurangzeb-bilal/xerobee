import { describe, expect, it } from "vitest";
import { asRole, assignableRoles, can, canManageMember } from "./roles";

describe("roles", () => {
  it("gives each role the permissions of the roles below it", () => {
    expect(can("reader", "rules.edit")).toBe(false);
    expect(can("editor", "rules.edit")).toBe(true);
    expect(can("editor", "checks.edit")).toBe(true);
    expect(can("editor", "keys.manage")).toBe(false);
    expect(can("editor", "apps.manage")).toBe(false);
    expect(can("editor", "team.manage")).toBe(false);
    expect(can("admin", "keys.manage")).toBe(true);
    expect(can("admin", "apps.manage")).toBe(true);
    expect(can("admin", "team.manage")).toBe(true);
    expect(can("admin", "org.edit")).toBe(false);
    expect(can("owner", "org.edit")).toBe(true);
    expect(can("owner", "rules.edit")).toBe(true);
  });

  it("treats an unknown role as a reader", () => {
    expect(asRole("superuser")).toBe("reader");
    expect(can("superuser", "rules.edit")).toBe(false);
    expect(can("", "team.manage")).toBe(false);
  });

  it("lets owners assign any role and admins only lower ones", () => {
    expect(assignableRoles("owner")).toEqual(["owner", "admin", "editor", "reader"]);
    expect(assignableRoles("admin")).toEqual(["editor", "reader"]);
    expect(assignableRoles("editor")).toEqual([]);
    expect(assignableRoles("reader")).toEqual([]);
  });

  it("stops admins from managing owners or other admins", () => {
    expect(canManageMember("admin", "owner")).toBe(false);
    expect(canManageMember("admin", "admin")).toBe(false);
    expect(canManageMember("admin", "editor")).toBe(true);
    expect(canManageMember("owner", "owner")).toBe(true);
    expect(canManageMember("editor", "reader")).toBe(false);
  });
});

// Who may do what in the dashboard. Roles are ranked: each one can do
// everything the roles below it can.

export const ROLES = ["owner", "admin", "editor", "reader"] as const;
export type Role = (typeof ROLES)[number];

const RANK: Record<Role, number> = { owner: 4, admin: 3, editor: 2, reader: 1 };

export const ROLE_LABELS: Record<Role, string> = {
  owner: "Owner",
  admin: "Admin",
  editor: "Editor",
  reader: "Reader",
};

export const ROLE_SUMMARIES: Record<Role, string> = {
  owner: "Everything, including the organisation's name and other owners and admins.",
  admin: "Manages apps, API keys, and the editors and readers on the team.",
  editor: "Changes rules and built-in check settings.",
  reader: "Views rules, logs, keys, and settings, and can test values.",
};

export type Permission =
  | "rules.edit"
  | "checks.edit"
  | "apps.manage"
  | "keys.manage"
  | "team.manage"
  | "org.edit";

// The lowest role that holds each permission.
const NEEDS: Record<Permission, Role> = {
  "rules.edit": "editor",
  "checks.edit": "editor",
  "apps.manage": "admin",
  "keys.manage": "admin",
  "team.manage": "admin",
  "org.edit": "owner",
};

export function isRole(value: string): value is Role {
  return (ROLES as readonly string[]).includes(value);
}

// An unrecognised stored value gets the least access.
export function asRole(value: string): Role {
  return isRole(value) ? value : "reader";
}

export function can(role: string, permission: Permission): boolean {
  return RANK[asRole(role)] >= RANK[NEEDS[permission]];
}

// The roles this person may give to someone else. Owners may give any role;
// admins only the roles below their own.
export function assignableRoles(actorRole: string): Role[] {
  const actor = asRole(actorRole);
  if (actor === "owner") return [...ROLES];
  if (!can(actor, "team.manage")) return [];
  return ROLES.filter((role) => RANK[role] < RANK[actor]);
}

// Whether this person may change or remove someone who holds targetRole.
export function canManageMember(actorRole: string, targetRole: string): boolean {
  return assignableRoles(actorRole).includes(asRole(targetRole));
}

export function deniedMessage(role: string): string {
  return `Your role (${ROLE_LABELS[asRole(role)]}) can't change this. Ask an owner or admin.`;
}

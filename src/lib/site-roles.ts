import { getSql } from "@/lib/db";
import { isSuperAdminNick } from "@/lib/admin-role";
import {
  builtinRolePermissions,
  canOpenAdminPanel,
  isBuiltinRole,
  isSitePermission,
  roleSlug,
  sanitizeGrantablePermissions,
  type SitePermission,
} from "@/lib/site-permissions";

export type RoleRecord = {
  slug: string;
  label: string;
  builtin: boolean;
  permissions: string[];
};

const BUILTIN_LABELS: Record<string, string> = {
  user: "Гравець",
  wiki_editor: "Вікі редактор",
  economist: "Економіст",
  admin: "Адмін",
};

let ready = false;

function rowsOf(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? (value as Record<string, unknown>[]) : [];
}

async function ensureRoles(): Promise<void> {
  if (ready) return;
  const sql = getSql();
  await sql`ALTER TABLE users ALTER COLUMN role TYPE VARCHAR(40)`;
  await sql`
    CREATE TABLE IF NOT EXISTS site_roles (
      slug VARCHAR(32) PRIMARY KEY,
      label VARCHAR(40) NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;
  await sql`
    CREATE TABLE IF NOT EXISTS site_role_permissions (
      role_slug VARCHAR(32) NOT NULL REFERENCES site_roles(slug) ON DELETE CASCADE,
      permission VARCHAR(40) NOT NULL,
      PRIMARY KEY (role_slug, permission)
    )
  `;
  ready = true;
}

export async function readRoleSlug(userId: number): Promise<string> {
  const sql = getSql();
  const rows = rowsOf(await sql`
    SELECT role, username, game_nickname
    FROM users
    WHERE id = ${userId}
    LIMIT 1
  `);
  const row = rows[0];
  if (!row) return "user";
  const username = String(row.username ?? "");
  const nick = row.game_nickname == null ? null : String(row.game_nickname);
  if (isSuperAdminNick(nick) || isSuperAdminNick(username)) return "admin";
  return roleSlug(row.role);
}

export async function permissionsForSlug(slug: string): Promise<string[]> {
  const builtin = builtinRolePermissions(slug);
  if (builtin) return builtin;
  await ensureRoles();
  const sql = getSql();
  const rows = rowsOf(await sql`
    SELECT permission FROM site_role_permissions
    WHERE role_slug = ${slug}
  `);
  return rows
    .map((row) => String(row.permission ?? ""))
    .filter((permission) => isSitePermission(permission));
}

export async function userHasPermission(
  userId: number | null,
  permission: string,
): Promise<boolean> {
  if (!userId) return false;
  const slug = await readRoleSlug(userId);
  const permissions = await permissionsForSlug(slug);
  return permissions.includes(permission);
}

export async function requireSitePermission(
  userId: number | null,
  permission: string,
): Promise<number | null> {
  if (!userId) return null;
  return (await userHasPermission(userId, permission)) ? userId : null;
}

export async function requireAnySitePermission(
  userId: number | null,
  permissions: string[],
): Promise<number | null> {
  if (!userId) return null;
  const slug = await readRoleSlug(userId);
  const owned = new Set(await permissionsForSlug(slug));
  return permissions.some((permission) => owned.has(permission)) ? userId : null;
}

export async function roleExists(slug: string): Promise<boolean> {
  if (isBuiltinRole(slug)) return true;
  await ensureRoles();
  const sql = getSql();
  const rows = rowsOf(await sql`
    SELECT slug FROM site_roles WHERE slug = ${slug} LIMIT 1
  `);
  return rows.length > 0;
}

export function roleLabel(slug: string, customLabel?: string | null): string {
  return BUILTIN_LABELS[slug] || customLabel?.trim() || slug;
}

export async function listRoles(): Promise<RoleRecord[]> {
  await ensureRoles();
  const sql = getSql();
  const roles = rowsOf(await sql`SELECT slug, label FROM site_roles ORDER BY label ASC`);
  const perms = rowsOf(await sql`
    SELECT role_slug, permission FROM site_role_permissions
  `);
  const bySlug = new Map<string, string[]>();
  for (const row of perms) {
    const slug = String(row.role_slug ?? "");
    const permission = String(row.permission ?? "");
    const list = bySlug.get(slug) ?? [];
    if (isSitePermission(permission)) list.push(permission);
    bySlug.set(slug, list);
  }
  const builtin: RoleRecord[] = ["admin", "economist", "wiki_editor", "user"].map((slug) => ({
    slug,
    label: roleLabel(slug),
    builtin: true,
    permissions: builtinRolePermissions(slug) ?? [],
  }));
  const custom: RoleRecord[] = roles.map((row) => {
    const slug = String(row.slug);
    return {
      slug,
      label: String(row.label ?? slug),
      builtin: false,
      permissions: bySlug.get(slug) ?? [],
    };
  });
  return [...builtin, ...custom];
}

export async function createRole(
  labelRaw: unknown,
  slugRaw: unknown,
  permissionsRaw: unknown,
): Promise<{ ok: true; role: RoleRecord } | { ok: false; error: string }> {
  const label = typeof labelRaw === "string" ? labelRaw.trim() : "";
  const slug = String(slugRaw ?? "").toLowerCase().trim();
  if (label.length < 2 || label.length > 40) {
    return { ok: false, error: "Назва ролі має бути від 2 до 40 символів." };
  }
  if (!/^[a-z][a-z0-9_]{1,31}$/.test(slug)) {
    return { ok: false, error: "Код ролі: латиниця, цифри і _, до 32 символів." };
  }
  if (isBuiltinRole(slug)) {
    return { ok: false, error: "Цей код уже зайнятий системною роллю." };
  }
  const permissions = sanitizeGrantablePermissions(permissionsRaw);
  if (!permissions.length) {
    return { ok: false, error: "Оберіть хоча б один дозвіл." };
  }
  await ensureRoles();
  const sql = getSql();
  const existing = rowsOf(await sql`SELECT slug FROM site_roles WHERE slug = ${slug} LIMIT 1`);
  if (existing.length) return { ok: false, error: "Роль з таким кодом уже є." };
  await sql`INSERT INTO site_roles (slug, label) VALUES (${slug}, ${label})`;
  for (const permission of permissions) {
    await sql`
      INSERT INTO site_role_permissions (role_slug, permission)
      VALUES (${slug}, ${permission})
    `;
  }
  return {
    ok: true,
    role: { slug, label, builtin: false, permissions },
  };
}

export async function updateRolePermissions(
  slugRaw: unknown,
  permissionsRaw: unknown,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const slug = roleSlug(slugRaw);
  if (isBuiltinRole(slug)) {
    return { ok: false, error: "Системну роль не змінюють." };
  }
  if (!(await roleExists(slug))) return { ok: false, error: "Роль не знайдено." };
  const permissions = sanitizeGrantablePermissions(permissionsRaw);
  if (!permissions.length) return { ok: false, error: "Оберіть хоча б один дозвіл." };
  const sql = getSql();
  await sql`DELETE FROM site_role_permissions WHERE role_slug = ${slug}`;
  for (const permission of permissions) {
    await sql`
      INSERT INTO site_role_permissions (role_slug, permission)
      VALUES (${slug}, ${permission})
    `;
  }
  return { ok: true };
}

export async function deleteRole(
  slugRaw: unknown,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const slug = roleSlug(slugRaw);
  if (isBuiltinRole(slug)) return { ok: false, error: "Системну роль не видаляють." };
  if (!(await roleExists(slug))) return { ok: false, error: "Роль не знайдено." };
  const sql = getSql();
  await sql`UPDATE users SET role = 'user' WHERE role = ${slug}`;
  await sql`DELETE FROM site_roles WHERE slug = ${slug}`;
  return { ok: true };
}

export async function actorCanOpenAdmin(userId: number): Promise<boolean> {
  const permissions = await permissionsForSlug(await readRoleSlug(userId));
  return canOpenAdminPanel(permissions);
}

export type { SitePermission };

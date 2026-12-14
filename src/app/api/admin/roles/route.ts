import { NextResponse } from "next/server";

import { getSessionUserIdFromCookies } from "@/lib/auth-session";
import { SITE_PERMISSIONS } from "@/lib/site-permissions";
import {
  createRole,
  deleteRole,
  listRoles,
  requireSitePermission,
  updateRolePermissions,
} from "@/lib/site-roles";
import { listUsersForAdmin } from "@/lib/site-content";

export const dynamic = "force-dynamic";

async function guard() {
  return requireSitePermission(await getSessionUserIdFromCookies(), "roles.manage");
}

export async function GET() {
  try {
    const actorId = await guard();
    if (!actorId) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    const [roles, users] = await Promise.all([listRoles(), listUsersForAdmin()]);
    return NextResponse.json({
      permissions: SITE_PERMISSIONS,
      roles,
      users,
      actorId,
    });
  } catch {
    return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
  }
}

export async function POST(req: Request) {
  try {
    if (!(await guard())) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    const body = (await req.json()) as {
      label?: unknown;
      slug?: unknown;
      permissions?: unknown;
    };
    const result = await createRole(body.label, body.slug, body.permissions);
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: 400 });
    return NextResponse.json({ ok: true, role: result.role, roles: await listRoles() });
  } catch {
    return NextResponse.json({ error: "Не вдалося створити роль." }, { status: 400 });
  }
}

export async function PATCH(req: Request) {
  try {
    if (!(await guard())) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    const body = (await req.json()) as { slug?: unknown; permissions?: unknown };
    const result = await updateRolePermissions(body.slug, body.permissions);
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: 400 });
    return NextResponse.json({ ok: true, roles: await listRoles() });
  } catch {
    return NextResponse.json({ error: "Не вдалося зберегти дозволи." }, { status: 400 });
  }
}

export async function DELETE(req: Request) {
  try {
    if (!(await guard())) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    const slug = new URL(req.url).searchParams.get("slug");
    const result = await deleteRole(slug);
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: 400 });
    return NextResponse.json({ ok: true, roles: await listRoles(), users: await listUsersForAdmin() });
  } catch {
    return NextResponse.json({ error: "Не вдалося видалити роль." }, { status: 400 });
  }
}

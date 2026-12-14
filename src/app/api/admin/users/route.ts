import { NextResponse } from "next/server";
import { getSessionUserIdFromCookies } from "@/lib/auth-session";
import {
  deleteUserAccount,
  listUsersForAdmin,
  setUserRole,
} from "@/lib/site-content";
import { requireSitePermission, roleExists } from "@/lib/site-roles";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const userId = await requireSitePermission(
      await getSessionUserIdFromCookies(),
      "roles.manage",
    );
    if (!userId) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    const users = await listUsersForAdmin();
    return NextResponse.json({ users });
  } catch {
    return NextResponse.json(
      { error: "Database unavailable" },
      { status: 503 },
    );
  }
}

export async function PATCH(req: Request) {
  try {
    const actorId = await requireSitePermission(
      await getSessionUserIdFromCookies(),
      "roles.manage",
    );
    if (!actorId) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
    }

    const b = body as { userId?: unknown; role?: unknown };
    const targetId = Number(b.userId);
    if (!Number.isFinite(targetId) || targetId < 1) {
      return NextResponse.json({ error: "Некоректний userId." }, { status: 400 });
    }
    const role = String(b.role ?? "").toLowerCase().trim();
    if (!(await roleExists(role))) {
      return NextResponse.json(
        { error: "Такої ролі немає." },
        { status: 400 },
      );
    }

    const result = await setUserRole(targetId, role, actorId);
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: 400 });
    }
    const users = await listUsersForAdmin();
    return NextResponse.json({ ok: true, users });
  } catch {
    return NextResponse.json(
      { error: "Database unavailable" },
      { status: 503 },
    );
  }
}

export async function DELETE(req: Request) {
  try {
    const actorId = await requireSitePermission(
      await getSessionUserIdFromCookies(),
      "roles.manage",
    );
    if (!actorId) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const targetId = Number(new URL(req.url).searchParams.get("userId"));
    if (!Number.isFinite(targetId) || targetId < 1) {
      return NextResponse.json({ error: "Некоректний userId." }, { status: 400 });
    }

    const result = await deleteUserAccount(targetId, actorId);
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: 400 });
    }
    const users = await listUsersForAdmin();
    return NextResponse.json({ ok: true, users });
  } catch {
    return NextResponse.json(
      { error: "Database unavailable" },
      { status: 503 },
    );
  }
}

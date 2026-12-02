import { NextResponse } from "next/server";

import { getSessionUserIdFromCookies } from "@/lib/auth-session";
import { requireSitePermission } from "@/lib/site-roles";
import { getExchangeSettings, saveExchangeSettings } from "@/lib/site-content";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const userId = await requireSitePermission(
      await getSessionUserIdFromCookies(),
      "exchange.settings",
    );
    if (!userId) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    return NextResponse.json(await getExchangeSettings());
  } catch {
    return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
  }
}

export async function PUT(req: Request) {
  try {
    const userId = await requireSitePermission(
      await getSessionUserIdFromCookies(),
      "exchange.settings",
    );
    if (!userId) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: "Некоректний запит." }, { status: 400 });
    }
    const raw = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
    const saved = await saveExchangeSettings({
      orePerRelic: Number(raw.orePerRelic),
      monthlyLimit: Number(raw.monthlyLimit),
    });
    if (!saved) {
      return NextResponse.json(
        { error: "Курс від 1 до 64 руди, ліміт від 1 до 500 реліктів." },
        { status: 400 },
      );
    }
    return NextResponse.json(saved);
  } catch {
    return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
  }
}

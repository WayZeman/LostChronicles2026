import { NextResponse } from "next/server";

import {
  MONTHLY_RELIC_LIMIT,
  ORE_PER_RELIC,
  createExchange,
  listExchanges,
} from "@/lib/relic-exchange";
import { getSessionUserIdFromCookies } from "@/lib/auth-session";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const userId = await getSessionUserIdFromCookies();
    const data = await listExchanges(userId);
    return NextResponse.json({
      ok: true,
      rate: ORE_PER_RELIC,
      monthlyLimit: MONTHLY_RELIC_LIMIT,
      ...data,
    });
  } catch (error) {
    console.error("[exchange] list:", error instanceof Error ? error.message : "error");
    return NextResponse.json({ ok: false, error: "Не вдалося завантажити обмінник." }, { status: 500 });
  }
}

export async function POST(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Некоректний запит." }, { status: 400 });
  }
  const ore = body && typeof body === "object" ? (body as { ore?: unknown }).ore : undefined;
  try {
    const result = await createExchange(ore);
    if (!result.ok) {
      const status = result.error.startsWith("Увійдіть") ? 401 : 400;
      return NextResponse.json(result, { status });
    }
    return NextResponse.json(result);
  } catch (error) {
    console.error("[exchange] create:", error instanceof Error ? error.message : "error");
    return NextResponse.json({ ok: false, error: "Не вдалося зберегти заявку." }, { status: 500 });
  }
}

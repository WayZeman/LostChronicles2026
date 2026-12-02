import { NextResponse } from "next/server";

import { decideExchange } from "@/lib/relic-exchange";

export const dynamic = "force-dynamic";

export async function PATCH(
  req: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  const { id: raw } = await ctx.params;
  const id = Number(raw);
  if (!Number.isInteger(id) || id < 1) {
    return NextResponse.json({ ok: false, error: "Немає такої заявки." }, { status: 400 });
  }
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Некоректний запит." }, { status: 400 });
  }
  const status = body && typeof body === "object" ? (body as { status?: unknown }).status : undefined;
  if (status !== "approved" && status !== "rejected") {
    return NextResponse.json({ ok: false, error: "Невідомий статус." }, { status: 400 });
  }
  try {
    const result = await decideExchange(id, status);
    if (!result.ok) {
      const code = result.error.includes("адміністрація") ? 403 : 400;
      return NextResponse.json(result, { status: code });
    }
    return NextResponse.json(result);
  } catch (error) {
    console.error("[exchange] decide:", error instanceof Error ? error.message : "error");
    return NextResponse.json({ ok: false, error: "Не вдалося оновити заявку." }, { status: 500 });
  }
}

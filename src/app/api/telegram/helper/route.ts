import { NextResponse } from "next/server";

import { getLcMarketingSiteUrl } from "@/lib/site-base-url";
import {
  handleHelperUpdate,
  helperBotToken,
  setupTelegramHelperBot,
} from "@/lib/telegram-helper-bot";

export const dynamic = "force-dynamic";

function setupSecretOk(req: Request): boolean {
  const url = new URL(req.url);
  const secret =
    process.env.TELEGRAM_HELPER_WEBHOOK_SECRET?.trim() ||
    process.env.CRON_SECRET?.trim() ||
    "";
  if (!secret) return false;
  const query = url.searchParams.get("secret")?.trim();
  const auth = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim();
  return query === secret || auth === secret;
}

function webhookSecretOk(req: Request): boolean {
  const expected = process.env.TELEGRAM_HELPER_WEBHOOK_SECRET?.trim() || "";
  if (!expected) return true;
  return req.headers.get("x-telegram-bot-api-secret-token")?.trim() === expected;
}

/**
 * Віджет-бот помічника.
 * Setup: GET /api/telegram/helper?setup=1&secret=…
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  if (url.searchParams.get("setup") !== "1") {
    return NextResponse.json({
      ok: true,
      bot: "helper",
      hint: "GET ?setup=1&secret=… to set the webhook",
    });
  }
  if (!setupSecretOk(req)) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  if (!helperBotToken()) {
    return NextResponse.json(
      { ok: false, error: "TELEGRAM_HELPER_BOT_TOKEN missing" },
      { status: 500 },
    );
  }
  const base = process.env.NEXT_PUBLIC_SITE_URL?.trim() || getLcMarketingSiteUrl();
  const webhookUrl = `${base.replace(/\/$/, "")}/api/telegram/helper`;
  const result = await setupTelegramHelperBot(webhookUrl);
  return NextResponse.json(result, { status: result.ok ? 200 : 500 });
}

export async function POST(req: Request) {
  if (!webhookSecretOk(req)) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }
  if (!helperBotToken()) {
    return NextResponse.json({ ok: false }, { status: 503 });
  }
  let update: unknown;
  try {
    update = await req.json();
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }
  try {
    await handleHelperUpdate(update);
  } catch (error) {
    console.error("[telegram-helper] update failed:", error instanceof Error ? error.message : "error");
  }
  return NextResponse.json({ ok: true });
}

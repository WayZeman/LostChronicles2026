import { getSql } from "@/lib/db";
import { isSuperAdminNick } from "@/lib/admin-role";
import { getSessionUserIdFromCookies } from "@/lib/auth-session";
import { getLcMarketingSiteUrl } from "@/lib/site-base-url";
import { roleSlug } from "@/lib/site-permissions";
import { permissionsForSlug } from "@/lib/site-roles";
import { getExchangeSettings } from "@/lib/site-content";

export const ORE_PER_RELIC = 4;
export const MONTHLY_RELIC_LIMIT = 30;

export type ExchangeStatus = "pending" | "approved" | "rejected";

export type ExchangeViewer = {
  id: number;
  name: string;
  canApprove: boolean;
  approved: number;
  pending: number;
  remaining: number;
};

export type ExchangeTx = {
  id: number;
  playerName: string;
  ore: number;
  relics: number;
  status: ExchangeStatus;
  createdAt: string;
  mine: boolean;
};

type ViewerRow = {
  id: number;
  username: string;
  gameNickname: string | null;
  canApprove: boolean;
};

let ready = false;

function rowsOf(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? (value as Record<string, unknown>[]) : [];
}

function num(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

export function relicsForOre(ore: number, rate = ORE_PER_RELIC): number {
  if (!Number.isFinite(ore) || !Number.isInteger(rate) || rate < 1 || ore < rate) return 0;
  return Math.floor(ore / rate);
}

export function clampOre(value: unknown, rate = ORE_PER_RELIC): number | null {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isInteger(n) || n < rate || n > 9999) return null;
  return n;
}

function kyivParts(date: Date) {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: "Europe/Kyiv",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  return Object.fromEntries(fmt.formatToParts(date).map((part) => [part.type, part.value]));
}

/** Початок календарного місяця за Києвом, у UTC. */
function kyivMonthStart(year: number, month: number): Date {
  const guess = new Date(Date.UTC(year, month - 1, 1, 0, 0, 0));
  const parts = kyivParts(guess);
  const asUtc = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(parts.hour),
    Number(parts.minute),
    Number(parts.second),
  );
  return new Date(guess.getTime() - (asUtc - guess.getTime()));
}

export function currentKyivMonthRange(now = new Date()): { start: Date; end: Date } {
  const parts = kyivParts(now);
  const year = Number(parts.year);
  const month = Number(parts.month);
  const start = kyivMonthStart(year, month);
  const end = kyivMonthStart(month === 12 ? year + 1 : year, month === 12 ? 1 : month + 1);
  return { start, end };
}

async function ensureTable(): Promise<void> {
  if (ready) return;
  const sql = getSql();
  await sql`
    CREATE TABLE IF NOT EXISTS relic_exchanges (
      id SERIAL PRIMARY KEY,
      user_id INT NOT NULL,
      player_name TEXT NOT NULL,
      ore INT NOT NULL,
      relics INT NOT NULL,
      status VARCHAR(16) NOT NULL DEFAULT 'pending',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      decided_at TIMESTAMPTZ,
      decided_by INT
    )
  `;
  await sql`
    CREATE INDEX IF NOT EXISTS relic_exchanges_user_month_idx
    ON relic_exchanges (user_id, created_at DESC)
  `;
  ready = true;
}

function playerName(username: string, gameNickname: string | null): string {
  const nick = gameNickname?.trim();
  return nick || username.trim() || "Гравець";
}

async function viewerRow(): Promise<ViewerRow | null> {
  const id = await getSessionUserIdFromCookies();
  if (!id) return null;
  const sql = getSql();
  const rows = rowsOf(await sql`
    SELECT id, username, game_nickname, role
    FROM users
    WHERE id = ${id}
    LIMIT 1
  `);
  const row = rows[0];
  if (!row) return null;
  const username = String(row.username ?? "");
  const gameNickname =
    row.game_nickname == null ? null : String(row.game_nickname);
  const slug =
    isSuperAdminNick(gameNickname) || isSuperAdminNick(username)
      ? "admin"
      : roleSlug(row.role);
  const permissions = await permissionsForSlug(slug);
  return {
    id: num(row.id),
    username,
    gameNickname,
    canApprove: permissions.includes("exchange.approve"),
  };
}

async function monthUsage(userId: number): Promise<{ approved: number; pending: number }> {
  const { start, end } = currentKyivMonthRange();
  const sql = getSql();
  const rows = rowsOf(await sql`
    SELECT status, COALESCE(SUM(relics), 0) AS relics
    FROM relic_exchanges
    WHERE user_id = ${userId}
      AND created_at >= ${start.toISOString()}
      AND created_at < ${end.toISOString()}
      AND status IN ('pending', 'approved')
    GROUP BY status
  `);
  let approved = 0;
  let pending = 0;
  for (const row of rows) {
    const relics = num(row.relics);
    if (row.status === "approved") approved = relics;
    if (row.status === "pending") pending = relics;
  }
  return { approved, pending };
}

function statusOf(value: unknown): ExchangeStatus {
  if (value === "approved" || value === "rejected") return value;
  return "pending";
}

export async function listExchanges(viewerId: number | null): Promise<{
  viewer: ExchangeViewer | null;
  transactions: ExchangeTx[];
  rate: number;
  monthlyLimit: number;
}> {
  await ensureTable();
  const config = await getExchangeSettings();
  const user = await viewerRow();
  const sql = getSql();
  const rows = rowsOf(await sql`
    SELECT id, user_id, player_name, ore, relics, status, created_at
    FROM relic_exchanges
    ORDER BY id DESC
    LIMIT 100
  `);
  const transactions: ExchangeTx[] = rows.map((row) => ({
    id: num(row.id),
    playerName: String(row.player_name ?? "Гравець"),
    ore: num(row.ore),
    relics: num(row.relics),
    status: statusOf(row.status),
    createdAt: new Date(String(row.created_at)).toISOString(),
    mine: viewerId != null && num(row.user_id) === viewerId,
  }));
  if (!user) {
    return { viewer: null, transactions, rate: config.orePerRelic, monthlyLimit: config.monthlyLimit };
  }
  const usage = await monthUsage(user.id);
  const remaining = Math.max(0, config.monthlyLimit - usage.approved - usage.pending);
  return {
    viewer: {
      id: user.id,
      name: playerName(user.username, user.gameNickname),
      canApprove: user.canApprove,
      approved: usage.approved,
      pending: usage.pending,
      remaining,
    },
    transactions,
    rate: config.orePerRelic,
    monthlyLimit: config.monthlyLimit,
  };
}

export async function createExchange(
  oreInput: unknown,
): Promise<{ ok: true; id: number; relics: number } | { ok: false; error: string }> {
  await ensureTable();
  const user = await viewerRow();
  if (!user) return { ok: false, error: "Увійдіть, щоб подати заявку." };
  const config = await getExchangeSettings();
  const ore = clampOre(oreInput, config.orePerRelic);
  if (ore == null) {
    return { ok: false, error: `Вкажіть цілу кількість руди від ${config.orePerRelic} до 9999.` };
  }
  const relics = relicsForOre(ore, config.orePerRelic);
  const usage = await monthUsage(user.id);
  const reserved = usage.approved + usage.pending;
  if (reserved + relics > config.monthlyLimit) {
    const left = config.monthlyLimit - reserved;
    return {
      ok: false,
      error:
        left > 0
          ? `Не можна отримати більше ${config.monthlyLimit} реліктів на місяць. Вам ще доступно ${left}.`
          : `Не можна отримати більше ${config.monthlyLimit} реліктів на місяць. Ліміт уже вичерпано.`,
    };
  }
  const sql = getSql();
  const inserted = rowsOf(await sql`
    INSERT INTO relic_exchanges (user_id, player_name, ore, relics)
    VALUES (${user.id}, ${playerName(user.username, user.gameNickname)}, ${ore}, ${relics})
    RETURNING id
  `);
  const id = num(inserted[0]?.id);
  if (!id) return { ok: false, error: "Не вдалося зберегти заявку." };
  await notifyExchangeRequest({
    id,
    playerName: playerName(user.username, user.gameNickname),
    ore,
    relics,
  });
  return { ok: true, id, relics };
}

export async function decideExchange(
  id: number,
  status: "approved" | "rejected",
): Promise<{ ok: true } | { ok: false; error: string }> {
  await ensureTable();
  const user = await viewerRow();
  if (!user?.canApprove) return { ok: false, error: "Погоджувати обмін можуть економіст і адміністрація." };
  const sql = getSql();
  const rows = rowsOf(await sql`
    UPDATE relic_exchanges
    SET status = ${status}, decided_at = NOW(), decided_by = ${user.id}
    WHERE id = ${id} AND status = 'pending'
    RETURNING id
  `);
  if (!rows.length) return { ok: false, error: "Заявку вже оброблено або її немає." };
  return { ok: true };
}

const EXCHANGE_ADMIN_USERNAME = "lostchronicles_ua";

/** Запам’ятати чат адміністратора, коли він пише боту сайту. */
export async function rememberExchangeAdmin(chatId: number): Promise<void> {
  if (!Number.isFinite(chatId)) return;
  await ensureTable();
  const sql = getSql();
  await sql`
    CREATE TABLE IF NOT EXISTS exchange_notify_chats (
      username TEXT PRIMARY KEY,
      chat_id BIGINT NOT NULL
    )
  `;
  await sql`
    INSERT INTO exchange_notify_chats (username, chat_id)
    VALUES (${EXCHANGE_ADMIN_USERNAME}, ${chatId})
    ON CONFLICT (username) DO UPDATE SET chat_id = EXCLUDED.chat_id
  `;
}

async function notifyChatId(): Promise<number | null> {
  const sql = getSql();
  const saved = rowsOf(await sql`
    SELECT chat_id FROM exchange_notify_chats
    WHERE username = ${EXCHANGE_ADMIN_USERNAME}
    LIMIT 1
  `);
  const direct = num(saved[0]?.chat_id);
  if (direct) return direct;
  try {
    const legacy = rowsOf(await sql`
      SELECT chat_id FROM tg_helper_admins
      WHERE username = ${EXCHANGE_ADMIN_USERNAME}
      LIMIT 1
    `);
    const id = num(legacy[0]?.chat_id);
    return id || null;
  } catch {
    return null;
  }
}

async function notifyExchangeRequest(row: {
  id: number;
  playerName: string;
  ore: number;
  relics: number;
}): Promise<void> {
  const token =
    process.env.TELEGRAM_SITE_BOT_TOKEN?.trim() ||
    process.env.TELEGRAM_BOT_TOKEN?.trim() ||
    process.env.TELEGRAM_HELPER_BOT_TOKEN?.trim() ||
    "";
  if (!token) return;
  try {
    const chatId = await notifyChatId();
    if (!chatId) return;
    const page = `${getLcMarketingSiteUrl()}/wiki/exchange`;
    const text =
      `<b>Нова заявка на обмін #${row.id}</b>\n` +
      `${escapeHtml(row.playerName)}\n` +
      `${row.ore} руди → ${row.relics} ${row.relics === 1 ? "релікт" : "реліктів"}\n` +
      page;
    await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        parse_mode: "HTML",
        disable_web_page_preview: true,
      }),
    });
  } catch (error) {
    console.error(
      "[exchange] telegram:",
      error instanceof Error ? error.message : "notify failed",
    );
  }
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

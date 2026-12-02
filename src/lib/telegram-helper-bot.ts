/**
 * Помічник Lost Chronicles у Telegram (віджети).
 * Env: TELEGRAM_HELPER_BOT_TOKEN, TELEGRAM_HELPER_ADMIN_USERNAME
 */

import { getSql } from "@/lib/db";
import { helperWidgetHtml } from "@/lib/telegram-helper-widget";

const ORE_PER_RELIC = 4;
const MAX_ORE = 9999;
const ADMIN_DEFAULT = "LostChronicles_ua";

type TgUser = {
  id: number;
  is_bot?: boolean;
  username?: string;
  first_name?: string;
  last_name?: string;
};

type HelperUpdate = {
  message?: {
    message_id: number;
    text?: string;
    chat: { id: number; type?: string };
    from?: TgUser;
  };
  callback_query?: {
    id: string;
    from: TgUser;
    data?: string;
    message?: { message_id: number; chat: { id: number } };
  };
  widget_query?: {
    id: string;
    from: TgUser;
    data?: string;
    chat?: { id: number; type?: string };
    message_id?: number;
  };
};

type ViewState = {
  v: "home" | "site" | "info" | "topic" | "ex";
  o: number;
  id: string;
  st: "" | "sent" | "wait" | "ok" | "no" | "err";
};

type Session = ViewState & {
  chatId: number;
  messageId: number;
  userId: number;
};

type ExchangeRow = {
  id: number;
  user_id: number;
  chat_id: number;
  widget_message_id: number;
  username: string;
  display_name: string;
  ore: number;
  relics: number;
  status: string;
};

let tablesReady = false;

export function helperBotToken(): string | null {
  return (
    process.env.TELEGRAM_HELPER_BOT_TOKEN?.trim() ||
    process.env.TELEGRAM_SITE_BOT_TOKEN?.trim() ||
    process.env.TELEGRAM_BOT_TOKEN?.trim() ||
    null
  );
}

export function helperAdminUsername(): string {
  return (
    process.env.TELEGRAM_HELPER_ADMIN_USERNAME?.trim() || ADMIN_DEFAULT
  ).replace(/^@/, "");
}

function rowsOf(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? (value as Record<string, unknown>[]) : [];
}

function num(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function plural(n: number, one: string, few: string, many: string): string {
  const n10 = n % 10;
  const n100 = n % 100;
  if (n10 === 1 && n100 !== 11) return `${n} ${one}`;
  if (n10 >= 2 && n10 <= 4 && (n100 < 12 || n100 > 14)) return `${n} ${few}`;
  return `${n} ${many}`;
}

function oreLabel(ore: number): string {
  return plural(ore, "руда", "руди", "руд");
}

function relicLabel(relics: number): string {
  return plural(relics, "релікт", "релікти", "реліктів");
}

function relicsFor(ore: number): number {
  return Math.floor(ore / ORE_PER_RELIC);
}

function clampOre(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(MAX_ORE, Math.floor(value)));
}

function emptyState(): ViewState {
  return { v: "home", o: 0, id: "", st: "" };
}

function stateJson(state: ViewState): string {
  return JSON.stringify({
    v: state.v,
    o: state.o,
    id: state.id,
    st: state.st,
  });
}

function displayName(user: TgUser | undefined): string {
  const name = [user?.first_name, user?.last_name].filter(Boolean).join(" ").trim();
  return name || "Гравець";
}

function esc(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

async function tg(
  method: string,
  body: Record<string, unknown>,
): Promise<{ ok: boolean; description?: string; result?: unknown }> {
  const token = helperBotToken();
  if (!token) return { ok: false, description: "TELEGRAM_HELPER_BOT_TOKEN missing" };
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = (await res.json()) as {
      ok?: boolean;
      description?: string;
      result?: unknown;
    };
    if (!data.ok) {
      return { ok: false, description: data.description || `HTTP ${res.status}` };
    }
    return { ok: true, result: data.result };
  } catch (error) {
    return {
      ok: false,
      description: error instanceof Error ? error.message : String(error),
    };
  }
}

async function ensureTables(): Promise<void> {
  if (tablesReady) return;
  const sql = getSql();
  await sql`
    CREATE TABLE IF NOT EXISTS tg_helper_sessions (
      chat_id BIGINT PRIMARY KEY,
      message_id BIGINT NOT NULL,
      user_id BIGINT NOT NULL,
      ore INT NOT NULL DEFAULT 0,
      view VARCHAR(16) NOT NULL DEFAULT 'home',
      topic VARCHAR(32) NOT NULL DEFAULT '',
      status VARCHAR(16) NOT NULL DEFAULT '',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;
  await sql`
    CREATE TABLE IF NOT EXISTS tg_helper_admins (
      username TEXT PRIMARY KEY,
      chat_id BIGINT NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;
  await sql`
    CREATE TABLE IF NOT EXISTS tg_helper_exchanges (
      id SERIAL PRIMARY KEY,
      user_id BIGINT NOT NULL,
      chat_id BIGINT NOT NULL,
      widget_message_id BIGINT,
      username TEXT NOT NULL DEFAULT '',
      display_name TEXT NOT NULL DEFAULT '',
      ore INT NOT NULL,
      relics INT NOT NULL,
      status VARCHAR(16) NOT NULL DEFAULT 'pending',
      admin_chat_id BIGINT,
      admin_message_id BIGINT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      decided_at TIMESTAMPTZ
    )
  `;
  await sql`
    CREATE INDEX IF NOT EXISTS tg_helper_exchanges_pending_idx
    ON tg_helper_exchanges (status, id)
  `;
  tablesReady = true;
}

function isAdminUsername(user: TgUser | undefined): boolean {
  return (user?.username || "").toLowerCase() === helperAdminUsername().toLowerCase();
}

async function rememberAdmin(user: TgUser, chatId: number): Promise<void> {
  if (!isAdminUsername(user)) return;
  const sql = getSql();
  const username = helperAdminUsername().toLowerCase();
  await sql`
    INSERT INTO tg_helper_admins (username, chat_id)
    VALUES (${username}, ${chatId})
    ON CONFLICT (username) DO UPDATE SET
      chat_id = EXCLUDED.chat_id,
      updated_at = NOW()
  `;
}

async function adminChatId(): Promise<number | null> {
  const sql = getSql();
  const rows = rowsOf(await sql`
    SELECT chat_id FROM tg_helper_admins
    WHERE username = ${helperAdminUsername().toLowerCase()}
    LIMIT 1
  `);
  const id = num(rows[0]?.chat_id);
  return id || null;
}

async function saveSession(session: Session): Promise<void> {
  const sql = getSql();
  await sql`
    INSERT INTO tg_helper_sessions (
      chat_id, message_id, user_id, ore, view, topic, status
    )
    VALUES (
      ${session.chatId},
      ${session.messageId},
      ${session.userId},
      ${session.o},
      ${session.v},
      ${session.id},
      ${session.st}
    )
    ON CONFLICT (chat_id) DO UPDATE SET
      message_id = EXCLUDED.message_id,
      user_id = EXCLUDED.user_id,
      ore = EXCLUDED.ore,
      view = EXCLUDED.view,
      topic = EXCLUDED.topic,
      status = EXCLUDED.status,
      updated_at = NOW()
  `;
}

async function getSession(chatId: number): Promise<Session | null> {
  const sql = getSql();
  const rows = rowsOf(await sql`
    SELECT chat_id, message_id, user_id, ore, view, topic, status
    FROM tg_helper_sessions
    WHERE chat_id = ${chatId}
    LIMIT 1
  `);
  const row = rows[0];
  if (!row) return null;
  const view = String(row.view || "home");
  const status = String(row.status || "");
  return {
    chatId: num(row.chat_id),
    messageId: num(row.message_id),
    userId: num(row.user_id),
    o: clampOre(num(row.ore)),
    v: isView(view) ? view : "home",
    id: String(row.topic || ""),
    st: isStatus(status) ? status : "",
  };
}

function isView(value: string): value is ViewState["v"] {
  return value === "home" || value === "site" || value === "info" || value === "topic" || value === "ex";
}

function isStatus(value: string): value is ViewState["st"] {
  return value === "" || value === "sent" || value === "wait" || value === "ok" || value === "no" || value === "err";
}

async function editWidget(chatId: number, messageId: number, state: ViewState): Promise<void> {
  if (!messageId) return;
  const result = await tg("editMessageWidgetData", {
    chat_id: chatId,
    message_id: messageId,
    chat_data: stateJson(state),
  });
  if (!result.ok && !/not modified/i.test(result.description || "")) {
    console.error("[telegram-helper] edit widget:", result.description);
  }
}

async function sendWidget(chatId: number, state: ViewState): Promise<number | null> {
  const result = await tg("sendWidget", {
    chat_id: chatId,
    html: helperWidgetHtml(),
    chat_data: stateJson(state),
    allow_queries: true,
    width: 0,
    height: 0,
    caption: "Помічник сервера",
  });
  if (!result.ok) {
    console.error("[telegram-helper] sendWidget:", result.description);
    return null;
  }
  const message = result.result as { message_id?: number } | undefined;
  return message?.message_id ?? null;
}

async function sendText(chatId: number, text: string, extra?: Record<string, unknown>): Promise<number | null> {
  const result = await tg("sendMessage", {
    chat_id: chatId,
    text,
    parse_mode: "HTML",
    ...extra,
  });
  if (!result.ok) {
    console.error("[telegram-helper] sendMessage:", result.description);
    return null;
  }
  const message = result.result as { message_id?: number } | undefined;
  return message?.message_id ?? null;
}

function applyAction(state: ViewState, code: string): ViewState {
  const next: ViewState = { ...state, st: state.v === "ex" ? state.st : "" };
  if (code === "h") return { ...next, v: "home", id: "" };
  if (code === "s") return { ...next, v: "site", id: "" };
  if (code === "i") return { ...next, v: "info", id: "" };
  if (code === "e") return { ...next, v: "ex" };
  if (code.startsWith("t:")) return { ...next, v: "topic", id: code.slice(2).slice(0, 32) };
  if (code === "p" || code === "m" || code === "P" || code === "M") {
    const delta = code === "p" ? 1 : code === "m" ? -1 : code === "P" ? 4 : -4;
    return { ...next, v: "ex", o: clampOre(state.o + delta), st: "" };
  }
  return next;
}

async function answerWidget(queryId: string, state: ViewState): Promise<void> {
  const result = await tg("answerWidgetQuery", {
    widget_query_id: queryId,
    data: stateJson(state),
  });
  if (!result.ok) {
    console.error("[telegram-helper] answerWidgetQuery:", result.description);
  }
}

async function notifyAdmin(row: ExchangeRow): Promise<"sent" | "wait"> {
  const chatId = await adminChatId();
  if (!chatId) return "wait";
  const who = row.username ? `${esc(row.display_name)} (@${esc(row.username)})` : esc(row.display_name);
  const messageId = await sendText(
    chatId,
    `<b>Заявка на обмін #${row.id}</b>\n${who}\n${esc(oreLabel(row.ore))} → ${esc(relicLabel(row.relics))}\nКурс: 4 руди = 1 релікт`,
    {
      reply_markup: {
        inline_keyboard: [[
          { text: "Схвалити", callback_data: `hx:ok:${row.id}` },
          { text: "Відхилити", callback_data: `hx:no:${row.id}` },
        ]],
      },
    },
  );
  if (!messageId) return "wait";
  const sql = getSql();
  await sql`
    UPDATE tg_helper_exchanges
    SET admin_chat_id = ${chatId}, admin_message_id = ${messageId}
    WHERE id = ${row.id}
  `;
  return "sent";
}

async function flushPending(adminId: number): Promise<void> {
  const sql = getSql();
  const rows = rowsOf(await sql`
    SELECT id, user_id, chat_id, widget_message_id, username, display_name, ore, relics, status
    FROM tg_helper_exchanges
    WHERE status = 'pending' AND admin_message_id IS NULL
    ORDER BY id ASC
    LIMIT 20
  `);
  for (const raw of rows) {
    const row = exchangeFrom(raw);
    const delivery = await notifyAdmin(row);
    if (delivery === "sent" && row.widget_message_id) {
      const state: ViewState = { v: "ex", o: row.ore, id: "", st: "sent" };
      await editWidget(row.chat_id, row.widget_message_id, state);
    }
    if (!adminId) break;
  }
}

function exchangeFrom(raw: Record<string, unknown>): ExchangeRow {
  return {
    id: num(raw.id),
    user_id: num(raw.user_id),
    chat_id: num(raw.chat_id),
    widget_message_id: num(raw.widget_message_id),
    username: String(raw.username || ""),
    display_name: String(raw.display_name || "Гравець"),
    ore: num(raw.ore),
    relics: num(raw.relics),
    status: String(raw.status || "pending"),
  };
}

async function submitExchange(session: Session, user: TgUser): Promise<ViewState> {
  const ore = clampOre(session.o);
  const relics = relicsFor(ore);
  if (relics < 1) return { ...session, v: "ex", o: ore, st: "" };
  const sql = getSql();
  const recent = rowsOf(await sql`
    SELECT id FROM tg_helper_exchanges
    WHERE user_id = ${user.id}
      AND status = 'pending'
      AND ore = ${ore}
      AND created_at > NOW() - INTERVAL '2 minutes'
    LIMIT 1
  `);
  if (recent.length) return { ...session, v: "ex", o: ore, st: "sent" };

  const inserted = rowsOf(await sql`
    INSERT INTO tg_helper_exchanges (
      user_id, chat_id, widget_message_id, username, display_name, ore, relics
    )
    VALUES (
      ${user.id},
      ${session.chatId},
      ${session.messageId},
      ${user.username || ""},
      ${displayName(user)},
      ${ore},
      ${relics}
    )
    RETURNING id, user_id, chat_id, widget_message_id, username, display_name, ore, relics, status
  `);
  const row = exchangeFrom(inserted[0] || {});
  if (!row.id) return { ...session, v: "ex", o: ore, st: "err" };
  const delivery = await notifyAdmin(row);
  return { ...session, v: "ex", o: ore, st: delivery };
}

async function onWidget(query: NonNullable<HelperUpdate["widget_query"]>): Promise<void> {
  const chatId = query.chat?.id;
  const messageId = query.message_id;
  if (!chatId || !messageId || query.chat?.type !== "private") {
    await answerWidget(query.id, emptyState());
    return;
  }
  await ensureTables();
  const current = (await getSession(chatId)) || {
    ...emptyState(),
    chatId,
    messageId,
    userId: query.from.id,
  };
  current.chatId = chatId;
  current.messageId = messageId;
  current.userId = query.from.id;
  const code = (query.data || "h").slice(0, 64);
  let next = applyAction(current, code);
  if (code === "go") next = await submitExchange({ ...current, ...next }, query.from);
  await saveSession({ ...current, ...next, chatId, messageId, userId: query.from.id });
  await answerWidget(query.id, next);
  await editWidget(chatId, messageId, next);
}

async function decide(query: NonNullable<HelperUpdate["callback_query"]>, approve: boolean, id: number): Promise<void> {
  await ensureTables();
  const sql = getSql();
  const allowed = isAdminUsername(query.from) || (await adminChatId()) === query.from.id;
  if (!allowed) {
    await tg("answerCallbackQuery", {
      callback_query_id: query.id,
      text: "Підтверджує лише адміністратор.",
      show_alert: false,
    });
    return;
  }
  const rows = rowsOf(await sql`
    SELECT id, user_id, chat_id, widget_message_id, username, display_name, ore, relics, status
    FROM tg_helper_exchanges
    WHERE id = ${id}
    LIMIT 1
  `);
  const row = rows[0] ? exchangeFrom(rows[0]) : null;
  if (!row) {
    await tg("answerCallbackQuery", { callback_query_id: query.id, text: "Заявку не знайдено." });
    return;
  }
  if (row.status !== "pending") {
    await tg("answerCallbackQuery", { callback_query_id: query.id, text: "Заявку вже оброблено." });
    return;
  }
  const status = approve ? "approved" : "rejected";
  await sql`
    UPDATE tg_helper_exchanges
    SET status = ${status}, decided_at = NOW()
    WHERE id = ${id} AND status = 'pending'
  `;
  await tg("answerCallbackQuery", {
    callback_query_id: query.id,
    text: approve ? "Схвалено" : "Відхилено",
  });
  const state: ViewState = { v: "ex", o: row.ore, id: "", st: approve ? "ok" : "no" };
  await editWidget(row.chat_id, row.widget_message_id, state);
  const session = await getSession(row.chat_id);
  if (session) {
    await saveSession({ ...session, ...state, chatId: row.chat_id });
    if (session.messageId !== row.widget_message_id) {
      await editWidget(row.chat_id, session.messageId, state);
    }
  }
  const text = approve
    ? "Заявку схвалено. Ваші релікти лежать у банківській комірці."
    : "Заявку відхилено. Якщо це помилка, напишіть адміністрації.";
  await sendText(row.chat_id, esc(text));
  if (query.message) {
    await tg("editMessageText", {
      chat_id: query.message.chat.id,
      message_id: query.message.message_id,
      parse_mode: "HTML",
      text: approve
        ? `<b>Заявку #${id} схвалено</b>\n${esc(oreLabel(row.ore))} → ${esc(relicLabel(row.relics))}`
        : `<b>Заявку #${id} відхилено</b>\n${esc(oreLabel(row.ore))} → ${esc(relicLabel(row.relics))}`,
    });
  }
}

async function openHelper(chatId: number, user: TgUser): Promise<void> {
  await ensureTables();
  await rememberAdmin(user, chatId);
  const previous = await getSession(chatId);
  const state: ViewState = previous
    ? { v: "home", o: previous.o, id: "", st: "" }
    : emptyState();
  const messageId = await sendWidget(chatId, state);
  if (!messageId) {
    await sendText(chatId, "Не вдалося відкрити помічника. Спробуйте ще раз за хвилину.");
    return;
  }
  await saveSession({
    ...state,
    chatId,
    messageId,
    userId: user.id,
  });
  if (isAdminUsername(user)) await flushPending(chatId);
}

async function setOreFromChat(chatId: number, user: TgUser, ore: number): Promise<void> {
  await ensureTables();
  const session = await getSession(chatId);
  if (!session?.messageId) {
    await openHelper(chatId, user);
    const created = await getSession(chatId);
    if (!created) return;
    const state: ViewState = { v: "ex", o: clampOre(ore), id: "", st: "" };
    await saveSession({ ...created, ...state });
    await editWidget(created.chatId, created.messageId, state);
    return;
  }
  const state: ViewState = { v: "ex", o: clampOre(ore), id: "", st: "" };
  await saveSession({ ...session, ...state, userId: user.id });
  await editWidget(chatId, session.messageId, state);
}

export async function handleHelperUpdate(
  update: unknown,
  opts?: { alongsideSiteBot?: boolean },
): Promise<void> {
  const alongside = opts?.alongsideSiteBot === true;
  const body = update as HelperUpdate;
  if (body.widget_query) {
    await onWidget(body.widget_query);
    return;
  }
  if (body.callback_query?.data) {
    const match = /^hx:(ok|no):(\d+)$/.exec(body.callback_query.data);
    if (match) {
      await decide(body.callback_query, match[1] === "ok", Number(match[2]));
    } else if (!alongside) {
      await tg("answerCallbackQuery", { callback_query_id: body.callback_query.id });
    }
    return;
  }
  const message = body.message;
  const text = message?.text?.trim();
  if (!message || !text || !message.from || message.from.is_bot) return;
  if (message.chat.type && message.chat.type !== "private") {
    if (!alongside) {
      await sendText(message.chat.id, "Відкрийте бота в особистих повідомленнях і натисніть /start.");
    }
    return;
  }
  if (/^\/start(?:@\w+)?(?:\s|$)/i.test(text)) {
    await openHelper(message.chat.id, message.from);
    return;
  }
  const amount = /^(\d{1,6})$/.exec(text);
  if (amount) {
    await setOreFromChat(message.chat.id, message.from, Number(amount[1]));
    return;
  }
  if (alongside) return;
  await sendText(
    message.chat.id,
    "Натисніть /start, щоб відкрити помічника. В обміннику напишіть кількість діамантової руди числом.",
  );
}

export async function setupTelegramHelperBot(webhookUrl: string): Promise<{
  ok: boolean;
  steps: Record<string, string>;
}> {
  const steps: Record<string, string> = {};
  const me = await tg("getMe", {});
  const username = (me.result as { username?: string } | undefined)?.username || "";
  if (username === "lostchronicles_bot") {
    steps.guard =
      "Це офіційний бот сайту. Помічник працює в ньому, назву і webhook не змінюю.";
    return { ok: false, steps };
  }
  const name = await tg("setMyName", { name: "LC Помічник" });
  steps.name = name.description || (name.ok ? "LC Помічник" : "failed");
  const short = await tg("setMyShortDescription", {
    short_description: "Сайт, довідка і обмін діамантової руди на релікти",
  });
  steps.short = short.description || (short.ok ? "ok" : "failed");
  const about = await tg("setMyDescription", {
    description:
      "Помічник Lost Chronicles.\n\n" +
      "• Сайт, карта, вікі\n" +
      "• Довідка по фішках сервера\n" +
      "• Обмін діамантової руди на релікти, курс 4 до 1\n\n" +
      "Натисніть /start.",
  });
  steps.about = about.description || (about.ok ? "ok" : "failed");
  const commands = await tg("setMyCommands", {
    commands: [
      { command: "start", description: "Відкрити помічника" },
      { command: "help", description: "Як користуватися" },
    ],
  });
  steps.commands = commands.description || (commands.ok ? "ok" : "failed");
  const menu = await tg("setChatMenuButton", { menu_button: { type: "commands" } });
  steps.menu = menu.description || (menu.ok ? "ok" : "failed");
  const secret = process.env.TELEGRAM_HELPER_WEBHOOK_SECRET?.trim() || "";
  const webhook = await tg("setWebhook", {
    url: webhookUrl,
    allowed_updates: ["message", "callback_query", "widget_query"],
    drop_pending_updates: false,
    ...(secret ? { secret_token: secret } : {}),
  });
  steps.webhook = webhook.description || (webhook.ok ? webhookUrl : "failed");
  const ok = name.ok && commands.ok && webhook.ok;
  return { ok, steps };
}

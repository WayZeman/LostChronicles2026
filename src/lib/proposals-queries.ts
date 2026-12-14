import { getSql } from "@/lib/db";
import { normalizeRole, type UserRole } from "@/lib/admin-role";
import { gameNicknameError } from "@/lib/game-nickname";
import {
  notifyProposalEndingSoonBatch,
  notifyProposalResultsBatch,
  notifyProposalTieExtendedBatch,
  type ProposalExpiredNotifyRow,
} from "@/lib/notify-proposal";
import {
  PROPOSAL_KIND_CHOICE,
  PROPOSAL_KIND_YES_NO,
  type ProposalKind,
  type ProposalOptionPublic,
  isProposalKind,
} from "@/lib/proposal-kinds";
import {
  PROPOSAL_MIN_VOTES_FOR_RESULT,
  PROPOSAL_TIE_EXTENSION_DAYS,
} from "@/lib/proposal-ui";

/** Результат `sql` у режимі рядків-об’єктів; тип драйвера занадто широкий для union. */
function rowsOf(r: unknown): Record<string, unknown>[] {
  return r as Record<string, unknown>[];
}

let authProviderColumnsEnsured = false;
let pollSchemaEnsured = false;

/** Discord + Google: колонки з db/migrations — без runtime DDL. */
async function ensureAuthProviderColumns(): Promise<void> {
  if (authProviderColumnsEnsured) return;
  authProviderColumnsEnsured = true;
}

/** kind + proposal_options: схема з db/migrations — без runtime DDL. */
async function ensurePollSchema(): Promise<void> {
  if (pollSchemaEnsured) return;
  pollSchemaEnsured = true;
}

export type ProposalRow = {
  id: number;
  user_id: number;
  title: string;
  description: string;
  kind: ProposalKind;
  status: string;
  /** Причина скасування адміном; null якщо авто / не скасовано. */
  cancel_reason: string | null;
  created_at: Date;
  ends_at: Date;
  author_username: string;
  yes_votes: number;
  no_votes: number;
  /** yes_no: 0|1; choice: не використовується (див. user_option_id) */
  user_vote: number | null;
  user_option_id: number | null;
  options: ProposalOptionPublic[];
  /** Сума голосів (для choice і кворуму). */
  total_votes: number;
};

function num(v: unknown): number {
  if (v === null || v === undefined) return 0;
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function asDate(v: unknown): Date {
  if (v instanceof Date) return v;
  return new Date(String(v));
}

function mapKind(v: unknown): ProposalKind {
  const s = String(v ?? "");
  return isProposalKind(s) ? s : PROPOSAL_KIND_YES_NO;
}

function mapProposalRow(
  r: Record<string, unknown>,
  options: ProposalOptionPublic[] = [],
): ProposalRow {
  const kind = mapKind(r.kind);
  const uv = r.user_vote;
  let userVote: number | null = null;
  if (uv !== null && uv !== undefined) {
    const n = num(uv);
    if (n === 0 || n === 1) userVote = n;
  }
  const uo = r.user_option_id;
  let userOptionId: number | null = null;
  if (uo !== null && uo !== undefined) {
    const n = num(uo);
    if (n > 0) userOptionId = n;
  }
  const yes = num(r.yes_votes);
  const no = num(r.no_votes);
  const optVotes = options.reduce((s, o) => s + o.votes, 0);
  const total =
    kind === PROPOSAL_KIND_CHOICE ? optVotes : yes + no;
  const rawReason = r.cancel_reason;
  const cancelReason =
    rawReason != null && String(rawReason).trim()
      ? String(rawReason).trim()
      : null;
  return {
    id: num(r.id),
    user_id: num(r.user_id),
    title: String(r.title ?? ""),
    description: String(r.description ?? ""),
    kind,
    status: String(r.status ?? ""),
    cancel_reason: cancelReason,
    created_at: asDate(r.created_at),
    ends_at: asDate(r.ends_at),
    author_username: String(r.author_username ?? ""),
    yes_votes: yes,
    no_votes: no,
    user_vote: kind === PROPOSAL_KIND_YES_NO ? userVote : null,
    user_option_id: kind === PROPOSAL_KIND_CHOICE ? userOptionId : null,
    options,
    total_votes: total,
  };
}

async function loadOptionsByProposalIds(
  proposalIds: number[],
): Promise<Map<number, ProposalOptionPublic[]>> {
  const map = new Map<number, ProposalOptionPublic[]>();
  if (proposalIds.length === 0) return map;
  const sql = getSql();
  const rows = rowsOf(await sql`
    SELECT
      o.id,
      o.proposal_id,
      o.label,
      o.sort_order,
      COALESCE(COUNT(v.id), 0)::int AS votes
    FROM proposal_options o
    LEFT JOIN votes v ON v.option_id = o.id
    WHERE o.proposal_id = ANY(${proposalIds})
    GROUP BY o.id, o.proposal_id, o.label, o.sort_order
    ORDER BY o.sort_order ASC, o.id ASC
  `);
  for (const r of rows) {
    const pid = num(r.proposal_id);
    const list = map.get(pid) ?? [];
    list.push({
      id: num(r.id),
      label: String(r.label ?? ""),
      sort_order: num(r.sort_order),
      votes: num(r.votes),
    });
    map.set(pid, list);
  }
  return map;
}

/** Чи є нічия з достатнім кворумом (тоді голосування не фіналізуємо). */
async function isQuorumTie(params: {
  id: number;
  kind: ReturnType<typeof mapKind>;
  yes: number;
  no: number;
  total: number;
}): Promise<boolean> {
  if (params.total < PROPOSAL_MIN_VOTES_FOR_RESULT) return false;
  if (params.kind === PROPOSAL_KIND_CHOICE) {
    const opts = (await loadOptionsByProposalIds([params.id])).get(params.id) ?? [];
    const max = opts.length ? Math.max(0, ...opts.map((o) => o.votes)) : 0;
    const leaders = opts.filter((o) => o.votes === max && max > 0);
    return leaders.length > 1;
  }
  return params.yes === params.no;
}

/**
 * Закриті пропозиції з нічиєю (до правила продовження) повертаємо в active
 * і даємо +1 добу від зараз.
 */
async function reopenTiedClosedProposals(): Promise<number> {
  const sql = getSql();
  const rows = rowsOf(await sql`
    SELECT
      p.id,
      p.title,
      COALESCE(p.kind, 'yes_no') AS kind,
      COALESCE(COUNT(v.id), 0)::int AS total_votes,
      COALESCE(SUM(CASE WHEN v.vote = 1 AND v.option_id IS NULL THEN 1 ELSE 0 END), 0)::int AS yes_votes,
      COALESCE(SUM(CASE WHEN v.vote = 0 AND v.option_id IS NULL THEN 1 ELSE 0 END), 0)::int AS no_votes
    FROM proposals p
    LEFT JOIN votes v ON v.proposal_id = p.id
    WHERE p.status = 'closed'
      AND p.ends_at < NOW()
    GROUP BY p.id, p.title, p.kind
  `);
  if (rows.length === 0) return 0;

  const toReopen: { id: number; title: string }[] = [];
  for (const r of rows) {
    const id = num(r.id);
    const tied = await isQuorumTie({
      id,
      kind: mapKind(r.kind),
      yes: num(r.yes_votes),
      no: num(r.no_votes),
      total: num(r.total_votes),
    });
    if (tied) {
      toReopen.push({ id, title: String(r.title ?? "") });
    }
  }
  if (toReopen.length === 0) return 0;

  const reopenIds = toReopen.map((x) => x.id);
  await sql`
    UPDATE proposals
    SET
      status = 'active',
      ends_at = NOW() + make_interval(days => ${PROPOSAL_TIE_EXTENSION_DAYS}),
      ending_soon_notified_at = NULL
    WHERE id = ANY(${reopenIds})
      AND status = 'closed'
  `;

  try {
    await notifyProposalTieExtendedBatch(toReopen);
  } catch (e) {
    console.error("[proposals] tie-extend notify (reopen) failed:", e);
  }

  return toReopen.length;
}

/** Закриває прострочені active-пропозиції; надсилає Discord/Telegram про результати (не блокує відповідь при помилках вебхуків).
 *  Якщо голосів менше PROPOSAL_MIN_VOTES_FOR_RESULT — статус cancelled (скасовано через низьку явку).
 *  Якщо кворум є, але нічия (рівна кількість) — ends_at += 1 доба, голосування триває. */
async function expireActiveProposals(): Promise<ProposalExpiredNotifyRow[]> {
  const sql = getSql();
  const minVotes = PROPOSAL_MIN_VOTES_FOR_RESULT;
  const expired = rowsOf(await sql`
    SELECT
      p.id,
      p.title,
      COALESCE(p.kind, 'yes_no') AS kind,
      COALESCE(COUNT(v.id), 0)::int AS total_votes,
      COALESCE(SUM(CASE WHEN v.vote = 1 AND v.option_id IS NULL THEN 1 ELSE 0 END), 0)::int AS yes_votes,
      COALESCE(SUM(CASE WHEN v.vote = 0 AND v.option_id IS NULL THEN 1 ELSE 0 END), 0)::int AS no_votes
    FROM proposals p
    LEFT JOIN votes v ON v.proposal_id = p.id
    WHERE p.status = 'active' AND p.ends_at < NOW()
    GROUP BY p.id, p.title, p.kind
  `);
  if (expired.length === 0) return [];

  const toCancel: number[] = [];
  const toClose: {
    id: number;
    title: string;
    kind: ReturnType<typeof mapKind>;
    yes: number;
    no: number;
    total: number;
  }[] = [];
  const toExtend: { id: number; title: string }[] = [];

  for (const r of expired) {
    const id = num(r.id);
    const kind = mapKind(r.kind);
    const total = num(r.total_votes);
    const yes = num(r.yes_votes);
    const no = num(r.no_votes);
    const title = String(r.title ?? "");

    if (total < minVotes) {
      toCancel.push(id);
      continue;
    }

    const tied = await isQuorumTie({ id, kind, yes, no, total });
    if (tied) {
      toExtend.push({ id, title });
    } else {
      toClose.push({
        id,
        title,
        kind,
        yes,
        no,
        total,
      });
    }
  }

  if (toExtend.length > 0) {
    const extendIds = toExtend.map((x) => x.id);
    await sql`
      UPDATE proposals
      SET
        ends_at = GREATEST(ends_at, NOW()) + make_interval(days => ${PROPOSAL_TIE_EXTENSION_DAYS}),
        ending_soon_notified_at = NULL
      WHERE id = ANY(${extendIds})
        AND status = 'active'
    `;
  }

  if (toCancel.length > 0) {
    await sql`
      UPDATE proposals
      SET status = 'cancelled'
      WHERE id = ANY(${toCancel})
        AND status = 'active'
    `;
  }

  if (toClose.length > 0) {
    const closeIds = toClose.map((c) => c.id);
    await sql`
      UPDATE proposals
      SET status = 'closed'
      WHERE id = ANY(${closeIds})
        AND status = 'active'
    `;
  }

  const closed: ProposalExpiredNotifyRow[] = [];

  for (const id of toCancel) {
    const row = expired.find((e) => num(e.id) === id);
    if (!row) continue;
    closed.push({
      id,
      title: String(row.title ?? ""),
      yes_votes: num(row.yes_votes),
      no_votes: num(row.no_votes),
      status: "cancelled",
      kind: mapKind(row.kind),
      total_votes: num(row.total_votes),
    });
  }

  for (const c of toClose) {
    let summary: string | undefined;
    if (c.kind === PROPOSAL_KIND_CHOICE) {
      const opts = (await loadOptionsByProposalIds([c.id])).get(c.id) ?? [];
      const max = opts.length ? Math.max(0, ...opts.map((o) => o.votes)) : 0;
      const leaders = opts.filter((o) => o.votes === max && max > 0);
      if (leaders.length === 0) summary = "Без голосів";
      else if (leaders.length > 1)
        summary = `Нічия: ${leaders.map((o) => o.label).join(", ")}`;
      else
        summary = `Переміг варіант «${leaders[0]!.label}» (${leaders[0]!.votes})`;
    }
    closed.push({
      id: c.id,
      title: c.title,
      yes_votes: c.yes,
      no_votes: c.no,
      status: "closed",
      kind: c.kind,
      total_votes: c.total,
      summary,
    });
  }

  // Обовʼязково await: інакше на Vercel serverless вебхуки обриваються після відповіді.
  try {
    if (toExtend.length > 0) {
      await notifyProposalTieExtendedBatch(toExtend);
    }
    if (closed.length > 0) {
      await notifyProposalResultsBatch(closed);
    }
  } catch (e) {
    console.error("[proposals] expire notify failed:", e);
  }
  return closed;
}

let endingSoonColumnEnsured = false;

/** Сповіщення в Discord/Telegram, коли до ends_at лишилась ≤1 год. */
async function sendProposalEndingSoonReminders(): Promise<number> {
  const sql = getSql();
  if (!endingSoonColumnEnsured) {
    try {
      await sql`
        ALTER TABLE proposals
        ADD COLUMN IF NOT EXISTS ending_soon_notified_at TIMESTAMPTZ
      `;
    } catch {
      /* колонка вже є */
    }
    endingSoonColumnEnsured = true;
  }
  const rows = rowsOf(await sql`
    UPDATE proposals
    SET ending_soon_notified_at = NOW()
    WHERE status = 'active'
      AND ends_at > NOW()
      AND ends_at <= NOW() + INTERVAL '1 hour'
      AND ending_soon_notified_at IS NULL
    RETURNING
      id,
      title,
      ends_at,
      (
        SELECT COUNT(*)::int
        FROM votes v
        WHERE v.proposal_id = proposals.id
      ) AS total_votes
  `);
  if (rows.length === 0) return 0;

  const batch = rows.map((r) => ({
    id: num(r.id),
    title: String(r.title ?? ""),
    ends_at: asDate(r.ends_at),
    total_votes: num(r.total_votes),
  }));

  try {
    await notifyProposalEndingSoonBatch(batch);
  } catch (e) {
    console.error("[proposals] ending-soon notify failed:", e);
  }
  return batch.length;
}

async function syncProposalLifecycle(): Promise<void> {
  await reopenTiedClosedProposals();
  await sendProposalEndingSoonReminders();
  await expireActiveProposals();
}

/** Легка синхронізація при читанні: нагадування «за годину» + закриття прострочених. */
export async function syncProposalsOnRead(): Promise<void> {
  await sendProposalEndingSoonReminders();
  await expireActiveProposals();
}

/** @deprecated use syncProposalsOnRead */
export async function syncExpiredProposalsOnRead(): Promise<void> {
  await syncProposalsOnRead();
}

export type ProposalQueryOptions = {
  /** Явно запустити закриття/нагадування (cron, мутації). Читання — без lifecycle. */
  syncLifecycle?: boolean;
};

export async function listProposalsForUser(
  currentUserId: number | null,
  options?: ProposalQueryOptions,
): Promise<ProposalRow[]> {
  await ensureAuthProviderColumns();
  await ensurePollSchema();
  if (options?.syncLifecycle) {
    await syncProposalLifecycle();
  }
  const sql = getSql();
  const uid = currentUserId ?? 0;
  const rows = rowsOf(await sql`
    SELECT
      p.id,
      p.user_id,
      p.title,
      p.description,
      COALESCE(p.kind, 'yes_no') AS kind,
      p.status,
      p.cancel_reason,
      p.created_at,
      p.ends_at,
      COALESCE(NULLIF(TRIM(u.game_nickname), ''), u.username) AS author_username,
      COALESCE(SUM(CASE WHEN v.vote = 1 AND v.option_id IS NULL THEN 1 ELSE 0 END), 0)::int AS yes_votes,
      COALESCE(SUM(CASE WHEN v.vote = 0 AND v.option_id IS NULL THEN 1 ELSE 0 END), 0)::int AS no_votes,
      (SELECT v2.vote FROM votes v2
       WHERE v2.proposal_id = p.id AND v2.user_id = ${uid}
       LIMIT 1) AS user_vote,
      (SELECT v2.option_id FROM votes v2
       WHERE v2.proposal_id = p.id AND v2.user_id = ${uid}
       LIMIT 1) AS user_option_id
    FROM proposals p
    INNER JOIN users u ON u.id = p.user_id
    LEFT JOIN votes v ON v.proposal_id = p.id
    GROUP BY p.id, p.user_id, p.title, p.description, p.kind, p.status, p.cancel_reason, p.created_at, p.ends_at, u.username, u.game_nickname
    ORDER BY p.created_at DESC
  `);
  const ids = rows.map((r) => num(r.id));
  const optionsMap = await loadOptionsByProposalIds(ids);
  return rows.map((r) =>
    mapProposalRow(r, optionsMap.get(num(r.id)) ?? []),
  );
}

export async function getProposalForUser(
  id: number,
  currentUserId: number | null,
  opts?: ProposalQueryOptions,
): Promise<ProposalRow | null> {
  await ensureAuthProviderColumns();
  await ensurePollSchema();
  if (opts?.syncLifecycle) {
    await syncProposalLifecycle();
  }
  const sql = getSql();
  const uid = currentUserId ?? 0;
  const rows = rowsOf(await sql`
    SELECT
      p.id,
      p.user_id,
      p.title,
      p.description,
      COALESCE(p.kind, 'yes_no') AS kind,
      p.status,
      p.cancel_reason,
      p.created_at,
      p.ends_at,
      COALESCE(NULLIF(TRIM(u.game_nickname), ''), u.username) AS author_username,
      COALESCE(SUM(CASE WHEN v.vote = 1 AND v.option_id IS NULL THEN 1 ELSE 0 END), 0)::int AS yes_votes,
      COALESCE(SUM(CASE WHEN v.vote = 0 AND v.option_id IS NULL THEN 1 ELSE 0 END), 0)::int AS no_votes,
      (SELECT v2.vote FROM votes v2
       WHERE v2.proposal_id = p.id AND v2.user_id = ${uid}
       LIMIT 1) AS user_vote,
      (SELECT v2.option_id FROM votes v2
       WHERE v2.proposal_id = p.id AND v2.user_id = ${uid}
       LIMIT 1) AS user_option_id
    FROM proposals p
    INNER JOIN users u ON u.id = p.user_id
    LEFT JOIN votes v ON v.proposal_id = p.id
    WHERE p.id = ${id}
    GROUP BY p.id, p.user_id, p.title, p.description, p.kind, p.status, p.cancel_reason, p.created_at, p.ends_at, u.username, u.game_nickname
    LIMIT 1
  `);
  if (!rows.length) return null;
  const optionsMap = await loadOptionsByProposalIds([id]);
  return mapProposalRow(rows[0]!, optionsMap.get(id) ?? []);
}

export function isProposalVotingOpen(row: {
  status: string;
  ends_at: Date;
}): boolean {
  if (row.status !== "active") return false;
  return new Date(row.ends_at).getTime() > Date.now();
}

/** Дострокове закриття автором з тими ж правилами кворуму, що й cron. */
export async function closeProposalByAuthor(
  proposalId: number,
  userId: number,
): Promise<boolean> {
  const sql = getSql();
  const rows = rowsOf(await sql`
    SELECT
      p.id,
      p.title,
      COALESCE(p.kind, 'yes_no') AS kind,
      COALESCE(COUNT(v.id), 0)::int AS total_votes,
      COALESCE(SUM(CASE WHEN v.vote = 1 AND v.option_id IS NULL THEN 1 ELSE 0 END), 0)::int AS yes_votes,
      COALESCE(SUM(CASE WHEN v.vote = 0 AND v.option_id IS NULL THEN 1 ELSE 0 END), 0)::int AS no_votes
    FROM proposals p
    LEFT JOIN votes v ON v.proposal_id = p.id
    WHERE p.id = ${proposalId}
      AND p.user_id = ${userId}
      AND p.status = 'active'
    GROUP BY p.id, p.title, p.kind
    LIMIT 1
  `);
  const row = rows[0];
  if (!row) return false;

  const id = num(row.id);
  const kind = mapKind(row.kind);
  const total = num(row.total_votes);
  const yes = num(row.yes_votes);
  const no = num(row.no_votes);

  if (total < PROPOSAL_MIN_VOTES_FOR_RESULT) {
    const updated = rowsOf(await sql`
      UPDATE proposals SET status = 'cancelled'
      WHERE id = ${id} AND user_id = ${userId} AND status = 'active'
      RETURNING id
    `);
    return updated.length > 0;
  }

  const tied = await isQuorumTie({ id, kind, yes, no, total });
  if (tied) {
    const updated = rowsOf(await sql`
      UPDATE proposals
      SET
        ends_at = GREATEST(ends_at, NOW()) + make_interval(days => ${PROPOSAL_TIE_EXTENSION_DAYS}),
        ending_soon_notified_at = NULL
      WHERE id = ${id} AND user_id = ${userId} AND status = 'active'
      RETURNING id
    `);
    return updated.length > 0;
  }

  const updated = rowsOf(await sql`
    UPDATE proposals SET status = 'closed'
    WHERE id = ${id} AND user_id = ${userId} AND status = 'active'
    RETURNING id
  `);
  return updated.length > 0;
}

export type AdminProposalListItem = {
  id: number;
  title: string;
  description: string;
  kind: ProposalKind;
  status: string;
  cancel_reason: string | null;
  created_at: Date;
  ends_at: Date;
  author_username: string;
  yes_votes: number;
  no_votes: number;
  total_votes: number;
  options: ProposalOptionPublic[];
};

/** Список пропозицій для адмін-панелі (активні першими). */
export async function listProposalsForAdmin(): Promise<AdminProposalListItem[]> {
  await ensureAuthProviderColumns();
  await ensurePollSchema();
  const sql = getSql();
  const rows = rowsOf(await sql`
    SELECT
      p.id,
      p.user_id,
      p.title,
      p.description,
      COALESCE(p.kind, 'yes_no') AS kind,
      p.status,
      p.cancel_reason,
      p.created_at,
      p.ends_at,
      COALESCE(NULLIF(TRIM(u.game_nickname), ''), u.username) AS author_username,
      COALESCE(SUM(CASE WHEN v.vote = 1 AND v.option_id IS NULL THEN 1 ELSE 0 END), 0)::int AS yes_votes,
      COALESCE(SUM(CASE WHEN v.vote = 0 AND v.option_id IS NULL THEN 1 ELSE 0 END), 0)::int AS no_votes
    FROM proposals p
    INNER JOIN users u ON u.id = p.user_id
    LEFT JOIN votes v ON v.proposal_id = p.id
    GROUP BY p.id, p.user_id, p.title, p.description, p.kind, p.status, p.cancel_reason, p.created_at, p.ends_at, u.username, u.game_nickname
    ORDER BY
      CASE WHEN p.status = 'active' THEN 0 ELSE 1 END,
      p.created_at DESC
  `);
  const ids = rows.map((r) => num(r.id));
  const optionsMap = await loadOptionsByProposalIds(ids);
  return rows.map((r) => {
    const mapped = mapProposalRow(r, optionsMap.get(num(r.id)) ?? []);
    return {
      id: mapped.id,
      title: mapped.title,
      description: mapped.description,
      kind: mapped.kind,
      status: mapped.status,
      cancel_reason: mapped.cancel_reason,
      created_at: mapped.created_at,
      ends_at: mapped.ends_at,
      author_username: mapped.author_username,
      yes_votes: mapped.yes_votes,
      no_votes: mapped.no_votes,
      total_votes: mapped.total_votes,
      options: mapped.options,
    };
  });
}

/** Скасування активної пропозиції адміністрацією з причиною. */
export async function cancelProposalByAdmin(
  proposalId: number,
  reason: string,
): Promise<{ id: number; title: string; cancel_reason: string } | null> {
  await ensurePollSchema();
  const trimmed = reason.trim();
  if (!trimmed) return null;
  const sql = getSql();
  const rows = rowsOf(await sql`
    UPDATE proposals
    SET status = 'cancelled',
        cancel_reason = ${trimmed}
    WHERE id = ${proposalId}
      AND status = 'active'
    RETURNING id, title, cancel_reason
  `);
  if (!rows.length) return null;
  return {
    id: num(rows[0]!.id),
    title: String(rows[0]!.title ?? ""),
    cancel_reason: String(rows[0]!.cancel_reason ?? trimmed).trim(),
  };
}

/** Видалення пропозиції лише автором (голоси зникають через ON DELETE CASCADE). */
export async function deleteProposalByAuthor(
  proposalId: number,
  userId: number,
): Promise<boolean> {
  const sql = getSql();
  const rows = rowsOf(await sql`
    DELETE FROM proposals
    WHERE id = ${proposalId} AND user_id = ${userId}
    RETURNING id
  `);
  return rows.length > 0;
}

export async function upsertDiscordUser(params: {
  discordId: string;
  username: string;
  avatar: string | null;
}): Promise<number> {
  await ensureAuthProviderColumns();
  const sql = getSql();
  const rows = rowsOf(await sql`
    INSERT INTO users (discord_id, username, avatar)
    VALUES (${params.discordId}, ${params.username}, ${params.avatar})
    ON CONFLICT (discord_id) DO UPDATE SET
      username = EXCLUDED.username,
      avatar = CASE
        WHEN users.custom_avatar IS NULL OR TRIM(users.custom_avatar) = ''
        THEN EXCLUDED.avatar
        ELSE users.avatar
      END
    RETURNING id
  `);
  const id = rows[0]?.id;
  return num(id);
}

export async function upsertGoogleUser(params: {
  googleId: string;
  username: string;
  avatarUrl: string | null;
}): Promise<number> {
  await ensureAuthProviderColumns();
  const sql = getSql();
  const rows = rowsOf(await sql`
    INSERT INTO users (google_id, username, avatar)
    VALUES (${params.googleId}, ${params.username}, ${params.avatarUrl})
    ON CONFLICT (google_id) DO UPDATE SET
      username = EXCLUDED.username,
      avatar = CASE
        WHEN users.custom_avatar IS NULL OR TRIM(users.custom_avatar) = ''
        THEN EXCLUDED.avatar
        ELSE users.avatar
      END
    RETURNING id
  `);
  const id = rows[0]?.id;
  return num(id);
}

export type LinkProviderResult = "linked" | "taken";

async function linkProviderAccount(
  userId: number,
  column: "discord_id" | "google_id",
  providerId: string,
): Promise<LinkProviderResult> {
  const id = providerId.trim();
  if (!id) return "taken";
  const sql = getSql();
  const existing = rowsOf(
    column === "discord_id"
      ? await sql`SELECT id FROM users WHERE discord_id = ${id} LIMIT 1`
      : await sql`SELECT id FROM users WHERE google_id = ${id} LIMIT 1`,
  );
  if (existing.length) {
    return num(existing[0]!.id) === userId ? "linked" : "taken";
  }
  try {
    const updated = rowsOf(
      column === "discord_id"
        ? await sql`
            UPDATE users
            SET discord_id = ${id}
            WHERE id = ${userId} AND discord_id IS NULL
            RETURNING id
          `
        : await sql`
            UPDATE users
            SET google_id = ${id}
            WHERE id = ${userId} AND google_id IS NULL
            RETURNING id
          `,
    );
    if (updated.length) return "linked";
  } catch {
    return "taken";
  }
  const mine = rowsOf(
    column === "discord_id"
      ? await sql`SELECT discord_id AS provider_id FROM users WHERE id = ${userId} LIMIT 1`
      : await sql`SELECT google_id AS provider_id FROM users WHERE id = ${userId} LIMIT 1`,
  );
  return String(mine[0]?.provider_id ?? "") === id ? "linked" : "taken";
}

export function linkDiscordAccount(
  userId: number,
  discordId: string,
): Promise<LinkProviderResult> {
  return linkProviderAccount(userId, "discord_id", discordId);
}

export function linkGoogleAccount(
  userId: number,
  googleId: string,
): Promise<LinkProviderResult> {
  return linkProviderAccount(userId, "google_id", googleId);
}

export async function getUserPublicById(id: number): Promise<{
  id: number;
  username: string;
  avatar: string | null;
  discord_id: string | null;
  google_id: string | null;
  game_nickname: string | null;
  custom_avatar: string | null;
  role: UserRole;
} | null> {
  await ensureAuthProviderColumns();
  const sql = getSql();
  const rows = rowsOf(await sql`
    SELECT id, username, avatar, discord_id, google_id, game_nickname, custom_avatar, role
    FROM users
    WHERE id = ${id}
    LIMIT 1
  `);
  const r = rows[0];
  if (!r) return null;
  const gameNickname =
    r.game_nickname === null || r.game_nickname === undefined
      ? null
      : String(r.game_nickname);
  const username = String(r.username ?? "");
  const role = normalizeRole(r.role);
  return {
    id: num(r.id),
    username,
    avatar: r.avatar === null || r.avatar === undefined ? null : String(r.avatar),
    discord_id:
      r.discord_id === null || r.discord_id === undefined
        ? null
        : String(r.discord_id),
    google_id:
      r.google_id === null || r.google_id === undefined
        ? null
        : String(r.google_id),
    game_nickname: gameNickname,
    custom_avatar:
      r.custom_avatar === null || r.custom_avatar === undefined
        ? null
        : String(r.custom_avatar),
    role,
  };
}

export async function userHasGameNickname(userId: number): Promise<boolean> {
  const u = await getUserPublicById(userId);
  return Boolean(u?.game_nickname?.trim());
}

/** Оновлює нік і/або кастомний аватар. null для customAvatar = не чіпати; "" = скинути. */
export async function updateUserProfile(params: {
  userId: number;
  gameNickname?: string;
  customAvatar?: string | null;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  await ensureAuthProviderColumns();
  const sql = getSql();

  if (params.gameNickname !== undefined) {
    const nick = params.gameNickname.trim();
    const nickErr = gameNicknameError(nick);
    if (nickErr) {
      return { ok: false, error: nickErr };
    }
    try {
      await sql`
        UPDATE users
        SET game_nickname = ${nick}
        WHERE id = ${params.userId}
      `;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/unique|duplicate/i.test(msg)) {
        return { ok: false, error: "Цей нікнейм уже зайнятий." };
      }
      throw err;
    }
  }

  if (params.customAvatar !== undefined) {
    const av =
      params.customAvatar === null || params.customAvatar === ""
        ? null
        : params.customAvatar;
    await sql`
      UPDATE users
      SET custom_avatar = ${av}
      WHERE id = ${params.userId}
    `;
  }

  return { ok: true };
}

export type ProposalVoterRow = {
  user_id: number;
  display_name: string;
  avatar: string | null;
  custom_avatar: string | null;
  discord_id: string | null;
  vote: 0 | 1;
  option_id: number | null;
};

export async function listProposalVoters(
  proposalId: number,
): Promise<ProposalVoterRow[]> {
  await ensureAuthProviderColumns();
  await ensurePollSchema();
  const sql = getSql();
  const rows = rowsOf(await sql`
    SELECT
      v.user_id,
      v.vote,
      v.option_id,
      COALESCE(NULLIF(TRIM(u.game_nickname), ''), u.username) AS display_name,
      u.avatar,
      u.custom_avatar,
      u.discord_id
    FROM votes v
    INNER JOIN users u ON u.id = v.user_id
    WHERE v.proposal_id = ${proposalId}
    ORDER BY v.created_at ASC
  `);
  return rows.map((r) => {
    const voteNum = num(r.vote);
    const optRaw = r.option_id;
    let optionId: number | null = null;
    if (optRaw !== null && optRaw !== undefined) {
      const n = num(optRaw);
      if (n > 0) optionId = n;
    }
    return {
      user_id: num(r.user_id),
      display_name: String(r.display_name ?? ""),
      avatar:
        r.avatar === null || r.avatar === undefined ? null : String(r.avatar),
      custom_avatar:
        r.custom_avatar === null || r.custom_avatar === undefined
          ? null
          : String(r.custom_avatar),
      discord_id:
        r.discord_id === null || r.discord_id === undefined
          ? null
          : String(r.discord_id),
      vote: (voteNum === 1 ? 1 : 0) as 0 | 1,
      option_id: optionId,
    };
  });
}

export async function createProposalRecord(params: {
  userId: number;
  title: string;
  description: string;
  endsAt: Date;
  kind?: ProposalKind;
  options?: string[];
}): Promise<number> {
  await ensurePollSchema();
  const sql = getSql();
  const kind = params.kind ?? PROPOSAL_KIND_YES_NO;
  const rows = rowsOf(await sql`
    INSERT INTO proposals (user_id, title, description, kind, status, ends_at)
    VALUES (
      ${params.userId},
      ${params.title},
      ${params.description},
      ${kind},
      'active',
      ${params.endsAt}
    )
    RETURNING id
  `);
  const id = num(rows[0]?.id);
  if (kind === PROPOSAL_KIND_CHOICE && params.options?.length) {
    let order = 0;
    for (const label of params.options) {
      await sql`
        INSERT INTO proposal_options (proposal_id, label, sort_order)
        VALUES (${id}, ${label}, ${order})
      `;
      order += 1;
    }
  }
  return id;
}

export async function setUserVote(params: {
  proposalId: number;
  userId: number;
  vote: 0 | 1;
}): Promise<void> {
  await ensurePollSchema();
  const sql = getSql();
  await sql`
    INSERT INTO votes (proposal_id, user_id, vote, option_id)
    VALUES (${params.proposalId}, ${params.userId}, ${params.vote}, NULL)
    ON CONFLICT (proposal_id, user_id) DO UPDATE SET
      vote = EXCLUDED.vote,
      option_id = NULL
  `;
}

/** Голос за варіант у choice-голосуванні. */
export async function setUserChoiceVote(params: {
  proposalId: number;
  userId: number;
  optionId: number;
}): Promise<boolean> {
  await ensurePollSchema();
  const sql = getSql();
  const ok = rowsOf(await sql`
    SELECT id FROM proposal_options
    WHERE id = ${params.optionId} AND proposal_id = ${params.proposalId}
    LIMIT 1
  `);
  if (!ok.length) return false;
  await sql`
    INSERT INTO votes (proposal_id, user_id, vote, option_id)
    VALUES (${params.proposalId}, ${params.userId}, 1, ${params.optionId})
    ON CONFLICT (proposal_id, user_id) DO UPDATE SET
      vote = 1,
      option_id = EXCLUDED.option_id
  `;
  return true;
}

/** Для cron: нагадування, reopen ties + expire (те саме, що й при завантаженні списку). */
export async function runExpireProposalsUpdate(): Promise<{
  closed: number;
  endingSoonNotified: number;
}> {
  await reopenTiedClosedProposals();
  const endingSoonNotified = await sendProposalEndingSoonReminders();
  const closed = await expireActiveProposals();
  return { closed: closed.length, endingSoonNotified };
}

export type ProposalCommentRow = {
  id: number;
  user_id: number;
  parent_id: number | null;
  body: string;
  created_at: Date;
  author_username: string;
  author_avatar: string | null;
  author_custom_avatar: string | null;
  author_discord_id: string | null;
};

function mapCommentRow(r: Record<string, unknown>): ProposalCommentRow {
  const parentRaw = r.parent_id;
  let parentId: number | null = null;
  if (parentRaw !== null && parentRaw !== undefined) {
    const n = num(parentRaw);
    if (n > 0) parentId = n;
  }
  return {
    id: num(r.id),
    user_id: num(r.user_id),
    parent_id: parentId,
    body: String(r.body ?? ""),
    created_at: asDate(r.created_at),
    author_username: String(r.author_username ?? ""),
    author_avatar:
      r.author_avatar === null || r.author_avatar === undefined
        ? null
        : String(r.author_avatar),
    author_custom_avatar:
      r.author_custom_avatar === null || r.author_custom_avatar === undefined
        ? null
        : String(r.author_custom_avatar),
    author_discord_id:
      r.author_discord_id === null || r.author_discord_id === undefined
        ? null
        : String(r.author_discord_id),
  };
}

let commentParentColumnEnsured = false;

async function ensureCommentParentColumn(): Promise<void> {
  if (commentParentColumnEnsured) return;
  commentParentColumnEnsured = true;
}

export async function listProposalComments(
  proposalId: number,
): Promise<ProposalCommentRow[]> {
  await ensureAuthProviderColumns();
  await ensureCommentParentColumn();
  const sql = getSql();
  const rows = rowsOf(await sql`
    SELECT
      c.id,
      c.user_id,
      c.parent_id,
      c.body,
      c.created_at,
      COALESCE(NULLIF(TRIM(u.game_nickname), ''), u.username) AS author_username,
      u.avatar AS author_avatar,
      u.custom_avatar AS author_custom_avatar,
      u.discord_id AS author_discord_id
    FROM proposal_comments c
    INNER JOIN users u ON u.id = c.user_id
    WHERE c.proposal_id = ${proposalId}
    ORDER BY c.created_at ASC
  `);
  return rows.map((r) => mapCommentRow(r));
}

/** Повертає null, якщо пропозиції немає або parent некоректний. */
export async function addProposalComment(params: {
  proposalId: number;
  userId: number;
  body: string;
  parentId?: number | null;
}): Promise<ProposalCommentRow | null> {
  await ensureAuthProviderColumns();
  await ensureCommentParentColumn();
  const sql = getSql();

  let parentId: number | null =
    params.parentId != null && Number.isFinite(params.parentId)
      ? Number(params.parentId)
      : null;

  if (parentId != null) {
    const parents = rowsOf(await sql`
      SELECT id, parent_id
      FROM proposal_comments
      WHERE id = ${parentId} AND proposal_id = ${params.proposalId}
      LIMIT 1
    `);
    const parent = parents[0];
    if (!parent) return null;
    // Одна глибина гілки: відповідь на відповідь чіпляємо до кореня
    const grand = parent.parent_id;
    if (grand !== null && grand !== undefined) {
      const g = num(grand);
      if (g > 0) parentId = g;
    }
  }

  const inserted = rowsOf(await sql`
    INSERT INTO proposal_comments (proposal_id, user_id, parent_id, body)
    SELECT ${params.proposalId}, ${params.userId}, ${parentId}, ${params.body}
    WHERE EXISTS (SELECT 1 FROM proposals WHERE id = ${params.proposalId})
    RETURNING id, user_id, parent_id, body, created_at
  `);
  const ins = inserted[0];
  if (!ins) return null;
  const uid = num(ins.user_id);
  const urows = rowsOf(await sql`
    SELECT
      COALESCE(NULLIF(TRIM(game_nickname), ''), username) AS author_username,
      avatar,
      custom_avatar,
      discord_id
    FROM users
    WHERE id = ${uid}
    LIMIT 1
  `);
  const u = urows[0];
  if (!u) return null;
  return mapCommentRow({
    ...ins,
    author_username: u.author_username,
    author_avatar: u.avatar,
    author_custom_avatar: u.custom_avatar,
    author_discord_id: u.discord_id,
  });
}

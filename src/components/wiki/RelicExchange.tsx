"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, ArrowRight } from "lucide-react";
import { discordLoginPath, googleLoginPath } from "@/lib/auth-paths";
import { cn } from "@/lib/utils";

type ExchangeStatus = "pending" | "approved" | "rejected";

type Viewer = {
  id: number;
  name: string;
  isAdmin: boolean;
  approved: number;
  pending: number;
  remaining: number;
};

type Tx = {
  id: number;
  playerName: string;
  ore: number;
  relics: number;
  status: ExchangeStatus;
  createdAt: string;
  mine: boolean;
};

const STATUS_LABEL: Record<ExchangeStatus, string> = {
  pending: "Очікує",
  approved: "Одобрено",
  rejected: "Відхилено",
};

function plural(n: number, one: string, few: string, many: string): string {
  const n10 = n % 10;
  const n100 = n % 100;
  if (n10 === 1 && n100 !== 11) return one;
  if (n10 >= 2 && n10 <= 4 && (n100 < 12 || n100 > 14)) return few;
  return many;
}

function count(n: number, one: string, few: string, many: string): string {
  return `${n} ${plural(n, one, few, many)}`;
}

function formatWhen(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString("uk-UA", {
    timeZone: "Europe/Kyiv",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function statusClass(status: ExchangeStatus): string {
  if (status === "approved") return "border-[#7dffa1]/40 bg-[#7dffa1]/10 text-[#7dffa1]";
  if (status === "rejected") return "border-[#ff8a80]/40 bg-[#ff8a80]/10 text-[#ff8a80]";
  return "border-[#ffd54f]/40 bg-[#ffd54f]/10 text-[#ffd54f]";
}

export function RelicExchange() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [viewer, setViewer] = useState<Viewer | null>(null);
  const [transactions, setTransactions] = useState<Tx[]>([]);
  const [limit, setLimit] = useState(30);
  const [oreText, setOreText] = useState("4");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState("");
  const [busyId, setBusyId] = useState<number | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/exchange", { credentials: "include" });
    const data = (await res.json()) as {
      ok?: boolean;
      error?: string;
      monthlyLimit?: number;
      viewer?: Viewer | null;
      transactions?: Tx[];
    };
    if (!res.ok || !data.ok) {
      throw new Error(data.error || "Не вдалося завантажити обмінник.");
    }
    setLimit(data.monthlyLimit ?? 30);
    setViewer(data.viewer ?? null);
    setTransactions(data.transactions ?? []);
  }, []);

  useEffect(() => {
    let cancelled = false;
    load()
      .catch((reason: unknown) => {
        if (!cancelled) {
          setError(reason instanceof Error ? reason.message : "Помилка завантаження.");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [load]);

  const ore = oreText === "" ? 0 : Number(oreText);
  const oreOk = Number.isInteger(ore) && ore >= 4;
  const relics = oreOk ? Math.floor(ore / 4) : 0;
  const rest = Number.isInteger(ore) && ore > 0 ? ore % 4 : 0;
  const remaining = viewer?.remaining ?? limit;
  const overLimit = relics > remaining;
  const used = viewer ? viewer.approved + viewer.pending : 0;
  const approvedPct = Math.min(100, ( (viewer?.approved ?? 0) / limit) * 100);
  const pendingPct = Math.min(100 - approvedPct, ((viewer?.pending ?? 0) / limit) * 100);

  function setOre(next: number) {
    const clamped = Math.min(9999, Math.max(0, next));
    setOreText(String(clamped));
  }

  async function submit() {
    setFormError("");
    setSubmitting(true);
    try {
      const res = await fetch("/api/exchange", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ore }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        setFormError(data.error || "Не вдалося подати заявку.");
        return;
      }
      setOreText("4");
      await load();
    } catch {
      setFormError("Немає зв’язку з сервером.");
    } finally {
      setSubmitting(false);
    }
  }

  async function decide(id: number, status: "approved" | "rejected") {
    setBusyId(id);
    try {
      const res = await fetch(`/api/exchange/${id}`, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        setFormError(data.error || "Не вдалося оновити заявку.");
        return;
      }
      await load();
    } catch {
      setFormError("Немає зв’язку з сервером.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header className="text-center">
        <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[var(--mc-text-subtle)]">
          Вікі · Довідник
        </p>
        <h1 className="lc-hero-title mt-2 text-3xl text-[var(--mc-text)] sm:text-4xl">
          Обмінник
        </h1>
        <p className="mx-auto mt-2 max-w-lg text-sm leading-relaxed text-[var(--mc-text-muted)]">
          Діамантова руда обмінюється на релікти. Після одобрення їх кладуть у банківську комірку.
        </p>
      </header>

      <div className="grid gap-2 sm:grid-cols-3">
        <Fact label="Курс" value="4 → 1" note="руда на релікт" />
        <Fact label="Ліміт" value={String(limit)} note="реліктів на місяць" />
        <Fact
          label={viewer ? viewer.name : "Доступно"}
          value={viewer ? String(remaining) : "—"}
          note={viewer ? "ще цього місяця" : "після входу"}
        />
      </div>

      {loading ? (
        <p className="py-8 text-center text-sm text-[var(--mc-text-muted)]">Завантаження…</p>
      ) : error ? (
        <p className="py-8 text-center text-sm text-[#ff8a80]" role="alert">
          {error}
        </p>
      ) : (
        <>
          <section className="rounded-lg border border-white/10 bg-black/30 p-4 sm:p-5">
            {viewer ? (
              <div className="mb-5">
                <div className="flex items-baseline justify-between gap-3 text-xs">
                  <p className="font-bold uppercase tracking-wider text-[var(--mc-text-subtle)]">
                    Місяць
                  </p>
                  <p className="tabular-nums text-[var(--mc-text-muted)]">
                    {used} / {limit}
                  </p>
                </div>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-black/60" aria-hidden>
                  <div className="flex h-full">
                    <div className="bg-[#7dffa1]" style={{ width: `${approvedPct}%` }} />
                    <div className="bg-[#ffd54f]" style={{ width: `${pendingPct}%` }} />
                  </div>
                </div>
                <p className="mt-2 text-xs text-[var(--mc-text-muted)]">
                  Одобрено {viewer.approved}, очікує {viewer.pending}.
                </p>
              </div>
            ) : null}

            <div className="grid items-stretch gap-3 md:grid-cols-[1fr_auto_1fr]">
              <div className="rounded-md border border-white/10 bg-black/40 p-4">
                <label
                  htmlFor="ore"
                  className="block text-[10px] font-bold uppercase tracking-[0.16em] text-[var(--mc-text-subtle)]"
                >
                  Діамантова руда
                </label>
                <input
                  id="ore"
                  inputMode="numeric"
                  value={oreText}
                  aria-invalid={overLimit}
                  aria-describedby={overLimit ? "exchange-limit" : undefined}
                  onChange={(event) => {
                    const digits = event.target.value.replace(/\D/g, "").slice(0, 4);
                    setOreText(digits);
                  }}
                  className={cn(
                    "lc-focus-ring mt-2 w-full bg-transparent text-4xl font-extrabold tabular-nums text-[var(--mc-text)] outline-none",
                    overLimit && "text-[#ffd54f]",
                  )}
                />
                <div className="mt-3 flex gap-1.5">
                  {[
                    ["−4", -4],
                    ["−1", -1],
                    ["+1", 1],
                    ["+4", 4],
                  ].map(([label, delta]) => (
                    <button
                      key={label}
                      type="button"
                      className="lc-focus-ring mc-btn-secondary min-h-9 flex-1 px-1 text-xs"
                      onClick={() => setOre((Number.isInteger(ore) ? ore : 0) + Number(delta))}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-center text-[#ffd54f]" aria-hidden>
                <ArrowRight className="size-5 rotate-90 md:rotate-0" />
              </div>

              <div
                className={cn(
                  "flex flex-col items-center justify-center rounded-md border px-4 py-5 text-center",
                  overLimit
                    ? "border-[#ffb020]/50 bg-[#3a2a10]/70"
                    : "border-[#ffd54f]/25 bg-black/40",
                )}
              >
                <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[var(--mc-text-subtle)]">
                  Ви отримаєте
                </p>
                <p
                  className={cn(
                    "mt-1 text-4xl font-extrabold tabular-nums",
                    overLimit ? "text-[#ffd54f]" : "text-[var(--mc-text)]",
                  )}
                >
                  {relics}
                </p>
                <p className="text-sm text-[var(--mc-text-muted)]">
                  {plural(relics, "релікт", "релікти", "реліктів")}
                </p>
              </div>
            </div>

            <div className="mt-4 space-y-3">
              {overLimit ? (
                <div
                  id="exchange-limit"
                  role="alert"
                  className="rounded-md border border-[#ffb020]/55 bg-[#3a2a10] px-3 py-3"
                >
                  <p className="flex items-start gap-2 text-sm font-bold text-[#ffd54f]">
                    <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
                    Не можна отримати більше {limit} реліктів на місяць
                  </p>
                  <p className="mt-1 pl-6 text-sm leading-relaxed text-[#ffe7a3]">
                    {viewer && remaining <= 0
                      ? "Ліміт цього місяця вже вичерпано. Новий обмін буде доступний з наступного місяця."
                      : `Ця кількість дасть ${count(relics, "релікт", "релікти", "реліктів")}, а доступно ще ${count(remaining, "релікт", "релікти", "реліктів")}.`}
                  </p>
                </div>
              ) : !oreOk ? (
                <p className="text-sm text-[var(--mc-text-muted)]">Мінімум 4 діамантової руди.</p>
              ) : (
                <p className="text-sm text-[var(--mc-text)]">
                  {count(ore, "руда", "руди", "руд")} → {count(relics, "релікт", "релікти", "реліктів")}
                  {rest > 0 ? `. Залишок ${count(rest, "руда", "руди", "руд")} не обмінюється.` : "."}
                </p>
              )}

              {formError ? (
                <p className="text-sm text-[#ff8a80]" role="alert">
                  {formError}
                </p>
              ) : null}

              {viewer ? (
                <button
                  type="button"
                  className="lc-focus-ring mc-btn-primary min-h-11 w-full px-4 text-sm disabled:opacity-50"
                  disabled={submitting || relics < 1 || overLimit}
                  onClick={() => void submit()}
                >
                  {submitting
                    ? "Надсилаємо…"
                    : overLimit
                      ? "Понад місячний ліміт"
                      : "Подати заявку"}
                </button>
              ) : (
                <div className="grid gap-2 sm:grid-cols-2">
                  <a
                    href={discordLoginPath("/wiki/exchange")}
                    className="lc-focus-ring mc-btn-primary inline-flex min-h-11 items-center justify-center px-4 text-sm"
                  >
                    Увійти через Discord
                  </a>
                  <a
                    href={googleLoginPath("/wiki/exchange")}
                    className="lc-focus-ring mc-btn-secondary inline-flex min-h-11 items-center justify-center px-4 text-sm"
                  >
                    Увійти через Google
                  </a>
                </div>
              )}
            </div>
          </section>

          <section className="space-y-3">
            <div className="flex items-end justify-between gap-3">
              <h2 className="text-lg font-extrabold text-[var(--mc-text)]">Заявки</h2>
              <p className="text-xs text-[var(--mc-text-muted)]">
                {transactions.length === 0 ? "Поки порожньо" : count(transactions.length, "запис", "записи", "записів")}
              </p>
            </div>
            {transactions.length === 0 ? (
              <p className="rounded-lg border border-dashed border-white/15 px-4 py-8 text-center text-sm text-[var(--mc-text-muted)]">
                Заявок ще немає. Перший обмін з’явиться тут.
              </p>
            ) : (
              <ul className="space-y-2">
                {transactions.map((tx) => (
                  <li
                    key={tx.id}
                    className="rounded-lg border border-white/10 bg-black/25 px-3 py-3 sm:px-4"
                  >
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold text-[var(--mc-text)]">
                          {tx.playerName}
                          {tx.mine ? <span className="font-semibold text-[#ffd54f]"> · ваша</span> : null}
                        </p>
                        <p className="mt-0.5 text-sm text-[var(--mc-text-muted)]">
                          {count(tx.ore, "руда", "руди", "руд")}
                          <span className="px-1.5 text-[#ffd54f]">→</span>
                          {count(tx.relics, "релікт", "релікти", "реліктів")}
                          <span className="px-1.5 text-white/20">·</span>
                          {formatWhen(tx.createdAt)}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={cn(
                            "inline-flex rounded-full border px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider",
                            statusClass(tx.status),
                          )}
                        >
                          {STATUS_LABEL[tx.status]}
                        </span>
                        {viewer?.isAdmin && tx.status === "pending" ? (
                          <>
                            <button
                              type="button"
                              className="lc-focus-ring rounded-md border border-[#7dffa1]/40 px-2.5 py-1 text-xs font-bold text-[#7dffa1] disabled:opacity-50"
                              disabled={busyId === tx.id}
                              onClick={() => void decide(tx.id, "approved")}
                            >
                              Одобрити
                            </button>
                            <button
                              type="button"
                              className="lc-focus-ring rounded-md border border-white/15 px-2.5 py-1 text-xs text-[var(--mc-text-muted)] disabled:opacity-50"
                              disabled={busyId === tx.id}
                              onClick={() => void decide(tx.id, "rejected")}
                            >
                              Відхилити
                            </button>
                          </>
                        ) : null}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  );
}

function Fact({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="rounded-lg border border-white/10 bg-black/30 px-3 py-3 text-center">
      <p className="truncate text-[10px] font-bold uppercase tracking-[0.16em] text-[var(--mc-text-subtle)]">
        {label}
      </p>
      <p className="mt-1 text-2xl font-extrabold tabular-nums text-[var(--mc-text)]">{value}</p>
      <p className="text-xs text-[var(--mc-text-muted)]">{note}</p>
    </div>
  );
}

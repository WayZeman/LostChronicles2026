"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { discordLoginPath, googleLoginPath } from "@/lib/auth-paths";
import { cn } from "@/lib/utils";

type ExchangeStatus = "pending" | "approved" | "rejected";

type Viewer = {
  id: number;
  name: string;
  canApprove: boolean;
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

function word(n: number, one: string, few: string, many: string): string {
  const n10 = n % 10;
  const n100 = n % 100;
  if (n10 === 1 && n100 !== 11) return one;
  if (n10 >= 2 && n10 <= 4 && (n100 < 12 || n100 > 14)) return few;
  return many;
}

function count(n: number, one: string, few: string, many: string): string {
  return `${n} ${word(n, one, few, many)}`;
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
  if (status === "approved") return "border-[#7dffa1]/40 bg-[#14301c] text-[#7dffa1]";
  if (status === "rejected") return "border-[#ff8a80]/40 bg-[#3a1616] text-[#ff8a80]";
  return "border-[#ffd54f]/40 bg-[#3a2e10] text-[#ffd54f]";
}

export function RelicExchange() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [viewer, setViewer] = useState<Viewer | null>(null);
  const [transactions, setTransactions] = useState<Tx[]>([]);
  const [limit, setLimit] = useState(30);
  const [rate, setRate] = useState(4);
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
      rate?: number;
      viewer?: Viewer | null;
      transactions?: Tx[];
    };
    if (!res.ok || !data.ok) {
      throw new Error(data.error || "Не вдалося завантажити обмінник.");
    }
    const nextRate = data.rate && data.rate > 0 ? data.rate : 4;
    setRate(nextRate);
    setLimit(data.monthlyLimit ?? 30);
    setViewer(data.viewer ?? null);
    setTransactions(data.transactions ?? []);
    setOreText((current) => (current === "" || current === "4" ? String(nextRate) : current));
  }, []);

  useEffect(() => {
    let cancelled = false;
    load()
      .catch((reason: unknown) => {
        if (!cancelled) setError(reason instanceof Error ? reason.message : "Помилка завантаження.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [load]);

  const ore = oreText === "" ? 0 : Number(oreText);
  const oreOk = Number.isInteger(ore) && ore >= rate;
  const relics = oreOk ? Math.floor(ore / rate) : 0;
  const rest = Number.isInteger(ore) && ore > 0 ? ore % rate : 0;
  const remaining = viewer?.remaining ?? limit;
  const overLimit = relics > remaining;
  const used = viewer ? viewer.approved + viewer.pending : 0;
  const approvedPct = Math.min(100, ((viewer?.approved ?? 0) / limit) * 100);
  const pendingPct = Math.min(100 - approvedPct, ((viewer?.pending ?? 0) / limit) * 100);

  function setOre(next: number) {
    setOreText(String(Math.min(9999, Math.max(0, next))));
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
      setOreText(String(rate));
      await load();
    } catch {
      setFormError("Немає зв’язку з сервером.");
    } finally {
      setSubmitting(false);
    }
  }

  async function decide(id: number, status: "approved" | "rejected") {
    setBusyId(id);
    setFormError("");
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
        <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-[#ffd54f]/80">
          Вікі · Економіка
        </p>
        <h1 className="lc-hero-title mt-2 text-3xl text-[var(--mc-text)] sm:text-5xl">Обмінник</h1>
        <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-[var(--mc-text-muted)]">
          Діамантова руда на релікти. Після одобрення їх кладуть у банківську комірку.
        </p>
      </header>

      <dl className="grid grid-cols-3 overflow-hidden rounded-lg border border-white/10 bg-black/30">
        <Stat label="Курс" value={`${rate} → 1`} />
        <Stat label="На місяць" value={String(limit)} />
        <Stat label="Вам ще" value={viewer ? String(remaining) : "—"} />
      </dl>

      {loading ? (
        <p className="py-10 text-center text-sm text-[var(--mc-text-muted)]">Завантаження…</p>
      ) : error ? (
        <p className="py-10 text-center text-sm text-[#ff8a80]" role="alert">{error}</p>
      ) : (
        <>
          <section className="overflow-hidden rounded-lg border border-white/10 bg-[#1a1a1a] shadow-[0_16px_40px_rgba(0,0,0,0.28)]">
            <div className="h-1 bg-gradient-to-r from-transparent via-[#ffd54f] to-transparent" />
            <div className="px-4 py-6 text-center sm:px-8 sm:py-8">
              <label htmlFor="ore" className="text-[11px] font-bold uppercase tracking-[0.18em] text-[var(--mc-text-subtle)]">
                Діамантова руда
              </label>
              <div className="mt-4 flex items-center justify-center gap-3 sm:gap-5">
                <button
                  type="button"
                  className="lc-focus-ring mc-btn-secondary h-12 min-w-12 shrink-0 px-2 text-sm sm:h-14 sm:min-w-14"
                  onClick={() => setOre((Number.isInteger(ore) ? ore : 0) - rate)}
                  aria-label={`Мінус ${rate} руди`}
                >
                  −{rate}
                </button>
                <input
                  id="ore"
                  inputMode="numeric"
                  value={oreText}
                  aria-invalid={overLimit}
                  aria-describedby={overLimit ? "exchange-limit" : undefined}
                  onChange={(event) => setOreText(event.target.value.replace(/\D/g, "").slice(0, 4))}
                  className={cn(
                    "lc-focus-ring w-28 bg-transparent text-center text-5xl font-extrabold tabular-nums text-[var(--mc-text)] outline-none sm:w-36 sm:text-6xl",
                    overLimit && "text-[#ffd54f]",
                  )}
                />
                <button
                  type="button"
                  className="lc-focus-ring mc-btn-secondary h-12 min-w-12 shrink-0 px-2 text-sm sm:h-14 sm:min-w-14"
                  onClick={() => setOre((Number.isInteger(ore) ? ore : 0) + rate)}
                  aria-label={`Плюс ${rate} руди`}
                >
                  +{rate}
                </button>
              </div>
            </div>

            <div className={cn("border-t px-4 py-6 text-center", overLimit ? "border-[#ffb020]/40 bg-[#2a2110]" : "border-white/10 bg-black/35")}>
              <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[var(--mc-text-subtle)]">Ви отримаєте</p>
              <p className={cn("mt-1 text-5xl font-extrabold tabular-nums sm:text-6xl", overLimit ? "text-[#ffd54f]" : "text-[var(--mc-text)]")}>
                {relics}
              </p>
              <p className="text-sm text-[var(--mc-text-muted)]">{word(relics, "релікт", "релікти", "реліктів")}</p>
            </div>

            <div className="space-y-3 px-4 py-4 sm:px-6">
              {viewer ? (
                <div>
                  <div className="flex items-baseline justify-between text-xs text-[var(--mc-text-muted)]">
                    <span>Цей місяць</span>
                    <span className="tabular-nums">{used} / {limit}</span>
                  </div>
                  <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-black/60" aria-hidden>
                    <div className="flex h-full">
                      <div className="bg-[#7dffa1]" style={{ width: `${approvedPct}%` }} />
                      <div className="bg-[#ffd54f]" style={{ width: `${pendingPct}%` }} />
                    </div>
                  </div>
                </div>
              ) : null}

              {overLimit ? (
                <div id="exchange-limit" role="alert" className="rounded-md border border-[#ffb020]/55 bg-[#3a2a10] px-3 py-3 text-left">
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
                <p className="text-center text-sm text-[var(--mc-text-muted)]">Мінімум {count(rate, "руда", "руди", "руд")}.</p>
              ) : (
                <p className="text-center text-sm text-[var(--mc-text)]">
                  {count(ore, "руда", "руди", "руд")} → {count(relics, "релікт", "релікти", "реліктів")}
                  {rest > 0 ? `. Залишок ${count(rest, "руда", "руди", "руд")} не обмінюється.` : "."}
                </p>
              )}

              {formError ? <p className="text-center text-sm text-[#ff8a80]" role="alert">{formError}</p> : null}

              {viewer ? (
                <button
                  type="button"
                  className="lc-focus-ring mc-btn-primary min-h-12 w-full px-4 text-sm disabled:opacity-50"
                  disabled={submitting || relics < 1 || overLimit}
                  onClick={() => void submit()}
                >
                  {submitting ? "Надсилаємо…" : overLimit ? "Понад місячний ліміт" : "Подати заявку"}
                </button>
              ) : (
                <div className="grid gap-2 sm:grid-cols-2">
                  <a href={discordLoginPath("/wiki/exchange")} className="lc-focus-ring mc-btn-primary inline-flex min-h-12 items-center justify-center px-4 text-sm">
                    Увійти через Discord
                  </a>
                  <a href={googleLoginPath("/wiki/exchange")} className="lc-focus-ring mc-btn-secondary inline-flex min-h-12 items-center justify-center px-4 text-sm">
                    Увійти через Google
                  </a>
                </div>
              )}
            </div>
          </section>

          <section className="space-y-3">
            <div className="flex items-end justify-between">
              <h2 className="text-lg font-extrabold text-[var(--mc-text)]">Заявки</h2>
              <p className="text-xs text-[var(--mc-text-muted)]">
                {transactions.length === 0 ? "Поки порожньо" : count(transactions.length, "запис", "записи", "записів")}
              </p>
            </div>
            {transactions.length === 0 ? (
              <p className="rounded-lg border border-dashed border-white/15 px-4 py-10 text-center text-sm text-[var(--mc-text-muted)]">
                Заявок ще немає.
              </p>
            ) : (
              <ul className="overflow-hidden rounded-lg border border-white/10">
                {transactions.map((tx, index) => (
                  <li key={tx.id} className={cn("bg-black/25 px-3 py-3 sm:px-4", index > 0 && "border-t border-white/10")}>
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
                          <span className="px-1.5 text-white/25">·</span>
                          {formatWhen(tx.createdAt)}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={cn("inline-flex rounded-full border px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider", statusClass(tx.status))}>
                          {STATUS_LABEL[tx.status]}
                        </span>
                        {viewer?.canApprove && tx.status === "pending" ? (
                          <>
                            <button type="button" className="lc-focus-ring rounded-md border border-[#7dffa1]/40 px-2.5 py-1 text-xs font-bold text-[#7dffa1] disabled:opacity-50" disabled={busyId === tx.id} onClick={() => void decide(tx.id, "approved")}>
                              Одобрити
                            </button>
                            <button type="button" className="lc-focus-ring rounded-md border border-white/15 px-2.5 py-1 text-xs text-[var(--mc-text-muted)] disabled:opacity-50" disabled={busyId === tx.id} onClick={() => void decide(tx.id, "rejected")}>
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

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="border-white/10 px-2 py-3 text-center [&:not(:first-child)]:border-l">
      <dt className="text-[10px] font-bold uppercase tracking-[0.14em] text-[var(--mc-text-subtle)]">{label}</dt>
      <dd className="mt-1 text-lg font-extrabold tabular-nums text-[var(--mc-text)] sm:text-2xl">{value}</dd>
    </div>
  );
}

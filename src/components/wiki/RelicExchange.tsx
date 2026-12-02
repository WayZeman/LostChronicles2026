"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AuthRequiredPanel } from "@/components/site/AuthRequiredPanel";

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
  if (n10 === 1 && n100 !== 11) return `${n} ${one}`;
  if (n10 >= 2 && n10 <= 4 && (n100 < 12 || n100 > 14)) return `${n} ${few}`;
  return `${n} ${many}`;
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

  const ore = Number(oreText);
  const relics = Number.isInteger(ore) && ore >= 4 ? Math.floor(ore / 4) : 0;
  const rest = Number.isInteger(ore) && ore > 0 ? ore % 4 : 0;
  const overLimit = viewer != null && relics > viewer.remaining;

  const hint = useMemo(() => {
    if (!Number.isInteger(ore) || ore < 4) return "Мінімум 4 діамантової руди.";
    if (overLimit) return `Цього місяця можна ще ${plural(viewer?.remaining ?? 0, "релікт", "релікти", "реліктів")}.`;
    return `${plural(ore, "руда", "руди", "руд")} → ${plural(relics, "релікт", "релікти", "реліктів")}`;
  }, [ore, overLimit, relics, viewer?.remaining]);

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
    <div className="space-y-8">
      <header className="text-center">
        <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[var(--mc-text-subtle)]">
          Вікі · Довідник
        </p>
        <h1 className="lc-hero-title mt-2 text-3xl text-[var(--mc-text)] sm:text-4xl">
          Обмінник
        </h1>
        <p className="mx-auto mt-2 max-w-lg text-sm leading-relaxed text-[var(--mc-text-muted)]">
          4 діамантової руди = 1 релікт. Після одобрення релікти кладуть у банківську комірку.
          Ліміт — {limit} реліктів на місяць.
        </p>
      </header>

      {loading ? (
        <p className="text-center text-sm text-[var(--mc-text-muted)]">Завантаження…</p>
      ) : error ? (
        <p className="text-center text-sm text-[#ff8a80]">{error}</p>
      ) : (
        <>
          {viewer ? (
            <section className="mx-auto max-w-md rounded-lg border border-white/10 bg-black/35 p-4 sm:p-5">
              <p className="text-sm text-[var(--mc-text-muted)]">
                {viewer.name}. Цього місяця одобрено {viewer.approved}, очікує {viewer.pending}.
                Можна ще {plural(viewer.remaining, "релікт", "релікти", "реліктів")}.
              </p>
              <label className="mt-4 block text-xs font-bold uppercase tracking-wider text-[var(--mc-text-subtle)]" htmlFor="ore">
                Діамантова руда
              </label>
              <input
                id="ore"
                inputMode="numeric"
                min={4}
                max={9999}
                value={oreText}
                onChange={(event) => setOreText(event.target.value.replace(/[^\d]/g, ""))}
                className="lc-focus-ring mt-2 w-full rounded-md border border-white/15 bg-black/40 px-3 py-2 text-lg text-[var(--mc-text)]"
              />
              <p className="mt-2 text-sm text-[var(--mc-text)]">{hint}</p>
              {rest > 0 && relics > 0 ? (
                <p className="mt-1 text-xs text-[var(--mc-text-muted)]">
                  Залишок {plural(rest, "руда", "руди", "руд")} не обмінюється.
                </p>
              ) : null}
              {formError ? <p className="mt-2 text-sm text-[#ff8a80]">{formError}</p> : null}
              <button
                type="button"
                className="lc-focus-ring mc-btn-primary mt-4 min-h-11 w-full px-4 text-sm disabled:opacity-50"
                disabled={submitting || relics < 1 || overLimit}
                onClick={() => void submit()}
              >
                {submitting ? "Надсилаємо…" : "Подати заявку"}
              </button>
            </section>
          ) : (
            <AuthRequiredPanel
              nextPath="/wiki/exchange"
              title="Обмін лише для своїх"
              description="Увійдіть, щоб подати заявку на обмін руди. Історію заявок видно всім."
            />
          )}

          <section className="space-y-3">
            <h2 className="text-center text-lg font-extrabold text-[var(--mc-text)]">Заявки</h2>
            {transactions.length === 0 ? (
              <p className="text-center text-sm text-[var(--mc-text-muted)]">Заявок ще немає.</p>
            ) : (
              <ul className="mx-auto max-w-2xl space-y-2">
                {transactions.map((tx) => (
                  <li
                    key={tx.id}
                    className="flex flex-col gap-2 rounded-lg border border-white/10 bg-black/30 px-3 py-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div>
                      <p className="text-sm font-bold text-[var(--mc-text)]">
                        {tx.playerName}
                        {tx.mine ? " · ваша" : ""}
                      </p>
                      <p className="text-sm text-[var(--mc-text-muted)]">
                        {plural(tx.ore, "руда", "руди", "руд")} → {plural(tx.relics, "релікт", "релікти", "реліктів")}
                        {" · "}
                        {formatWhen(tx.createdAt)}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span
                        className={
                          tx.status === "approved"
                            ? "text-xs font-bold uppercase tracking-wider text-[#7dffa1]"
                            : tx.status === "rejected"
                              ? "text-xs font-bold uppercase tracking-wider text-[#ff8a80]"
                              : "text-xs font-bold uppercase tracking-wider text-[#ffd54f]"
                        }
                      >
                        {STATUS_LABEL[tx.status]}
                      </span>
                      {viewer?.isAdmin && tx.status === "pending" ? (
                        <>
                          <button
                            type="button"
                            className="lc-focus-ring rounded-md border border-[#7dffa1]/40 px-2 py-1 text-xs font-bold text-[#7dffa1] disabled:opacity-50"
                            disabled={busyId === tx.id}
                            onClick={() => void decide(tx.id, "approved")}
                          >
                            Одобрити
                          </button>
                          <button
                            type="button"
                            className="lc-focus-ring rounded-md border border-white/15 px-2 py-1 text-xs text-[var(--mc-text-muted)] disabled:opacity-50"
                            disabled={busyId === tx.id}
                            onClick={() => void decide(tx.id, "rejected")}
                          >
                            Відхилити
                          </button>
                        </>
                      ) : null}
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

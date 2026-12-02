"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

export function AdminExchangeSettings() {
  const [orePerRelic, setOrePerRelic] = useState("4");
  const [monthlyLimit, setMonthlyLimit] = useState("30");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/admin/exchange-settings", { credentials: "include" })
      .then(async (res) => {
        const data = (await res.json()) as { orePerRelic?: number; monthlyLimit?: number; error?: string };
        if (!res.ok) throw new Error(data.error || "Не вдалося завантажити.");
        if (cancelled) return;
        setOrePerRelic(String(data.orePerRelic ?? 4));
        setMonthlyLimit(String(data.monthlyLimit ?? 30));
      })
      .catch((reason: unknown) => {
        if (!cancelled) setError(reason instanceof Error ? reason.message : "Помилка завантаження.");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function save() {
    setBusy(true);
    setError("");
    setSaved(false);
    try {
      const res = await fetch("/api/admin/exchange-settings", {
        method: "PUT",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orePerRelic: Number(orePerRelic),
          monthlyLimit: Number(monthlyLimit),
        }),
      });
      const data = (await res.json()) as { error?: string; orePerRelic?: number; monthlyLimit?: number };
      if (!res.ok) {
        setError(data.error || "Не вдалося зберегти.");
        return;
      }
      setOrePerRelic(String(data.orePerRelic ?? orePerRelic));
      setMonthlyLimit(String(data.monthlyLimit ?? monthlyLimit));
      setSaved(true);
    } catch {
      setError("Немає зв’язку з сервером.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-lg space-y-4">
      <p className="text-sm leading-relaxed text-[var(--mc-text-muted)]">
        Скільки діамантової руди дають один релікт і скільки реліктів гравець може отримати за календарний місяць.
        Заявки погоджують на сторінці обмінника.
      </p>
      <label className="block text-xs font-bold uppercase tracking-wider text-[var(--mc-text-subtle)]" htmlFor="exchange-rate">
        Руди за 1 релікт
        <input
          id="exchange-rate"
          inputMode="numeric"
          value={orePerRelic}
          onChange={(event) => setOrePerRelic(event.target.value.replace(/\D/g, "").slice(0, 2))}
          className="lc-focus-ring mt-2 w-full rounded-md border border-white/15 bg-black/40 px-3 py-2 text-lg font-bold tabular-nums text-[var(--mc-text)]"
        />
      </label>
      <label className="block text-xs font-bold uppercase tracking-wider text-[var(--mc-text-subtle)]" htmlFor="exchange-limit">
        Реліктів на місяць
        <input
          id="exchange-limit"
          inputMode="numeric"
          value={monthlyLimit}
          onChange={(event) => setMonthlyLimit(event.target.value.replace(/\D/g, "").slice(0, 3))}
          className="lc-focus-ring mt-2 w-full rounded-md border border-white/15 bg-black/40 px-3 py-2 text-lg font-bold tabular-nums text-[var(--mc-text)]"
        />
      </label>
      {error ? <p className="text-sm text-[#ff8a80]" role="alert">{error}</p> : null}
      {saved ? <p className="text-sm text-[#7dffa1]" role="status">Збережено.</p> : null}
      <div className="flex flex-col gap-2 sm:flex-row">
        <button
          type="button"
          disabled={busy}
          onClick={() => void save()}
          className="lc-focus-ring mc-btn-primary min-h-11 flex-1 px-4 text-sm disabled:opacity-50"
        >
          {busy ? "Зберігаємо…" : "Зберегти обмінник"}
        </button>
        <Link
          href="/wiki/exchange"
          className="lc-focus-ring mc-btn-secondary inline-flex min-h-11 flex-1 items-center justify-center px-4 text-sm"
        >
          Відкрити заявки
        </Link>
      </div>
    </div>
  );
}

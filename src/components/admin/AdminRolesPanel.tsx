"use client";

import { Trash2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { isSuperAdminNick } from "@/lib/admin-role";

type Permission = { id: string; group: string; label: string; hint: string };
type Role = { slug: string; label: string; builtin: boolean; permissions: string[] };
type Person = { id: number; username: string; game_nickname: string | null; role: string };

export function AdminRolesPanel() {
  const [permissions, setPermissions] = useState<Permission[]>([]);
  const [roles, setRoles] = useState<Role[]>([]);
  const [users, setUsers] = useState<Person[]>([]);
  const [actorId, setActorId] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [label, setLabel] = useState("");
  const [slug, setSlug] = useState("");
  const [draftPerms, setDraftPerms] = useState<string[]>([]);
  const [edits, setEdits] = useState<Record<string, string[]>>({});

  const load = useCallback(async () => {
    const res = await fetch("/api/admin/roles", { credentials: "include" });
    const data = (await res.json()) as {
      error?: string;
      permissions?: Permission[];
      roles?: Role[];
      users?: Person[];
      actorId?: number;
    };
    if (!res.ok) throw new Error(data.error || "Не вдалося завантажити ролі.");
    setPermissions(data.permissions ?? []);
    setRoles(data.roles ?? []);
    setUsers(data.users ?? []);
    setActorId(typeof data.actorId === "number" ? data.actorId : null);
    const next: Record<string, string[]> = {};
    for (const role of data.roles ?? []) {
      if (!role.builtin) next[role.slug] = role.permissions;
    }
    setEdits(next);
  }, []);

  useEffect(() => {
    let cancelled = false;
    load().catch((reason: unknown) => {
      if (!cancelled) setError(reason instanceof Error ? reason.message : "Помилка завантаження.");
    });
    return () => {
      cancelled = true;
    };
  }, [load]);

  const groups = useMemo(() => {
    const map = new Map<string, Permission[]>();
    for (const permission of permissions) {
      const list = map.get(permission.group) ?? [];
      list.push(permission);
      map.set(permission.group, list);
    }
    return [...map.entries()];
  }, [permissions]);

  function toggle(list: string[], id: string, on: boolean) {
    return on ? [...list, id] : list.filter((item) => item !== id);
  }

  async function create() {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const res = await fetch("/api/admin/roles", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ label, slug, permissions: draftPerms }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(data.error || "Не вдалося створити роль.");
        return;
      }
      setLabel("");
      setSlug("");
      setDraftPerms([]);
      setNotice("Роль створено.");
      await load();
    } catch {
      setError("Немає зв’язку з сервером.");
    } finally {
      setBusy(false);
    }
  }

  async function saveRole(roleSlug: string) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const res = await fetch("/api/admin/roles", {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slug: roleSlug, permissions: edits[roleSlug] ?? [] }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(data.error || "Не вдалося зберегти дозволи.");
        return;
      }
      setNotice("Дозволи збережено.");
      await load();
    } catch {
      setError("Немає зв’язку з сервером.");
    } finally {
      setBusy(false);
    }
  }

  async function removeRole(roleSlug: string) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const res = await fetch(`/api/admin/roles?slug=${encodeURIComponent(roleSlug)}`, {
        method: "DELETE",
        credentials: "include",
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(data.error || "Не вдалося видалити роль.");
        return;
      }
      setNotice("Роль видалено. Гравці з нею стали звичайними.");
      await load();
    } catch {
      setError("Немає зв’язку з сервером.");
    } finally {
      setBusy(false);
    }
  }

  async function assign(userId: number, role: string) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const res = await fetch("/api/admin/users", {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId, role }),
      });
      const data = (await res.json()) as { error?: string; users?: Person[] };
      if (!res.ok) {
        setError(data.error || "Не вдалося змінити роль.");
        return;
      }
      if (data.users) setUsers(data.users);
      setNotice("Роль гравця оновлено.");
    } catch {
      setError("Немає зв’язку з сервером.");
    } finally {
      setBusy(false);
    }
  }

  async function removeUser(person: Person) {
    const name = person.game_nickname || person.username;
    if (!window.confirm(`Видалити профіль ${name}? Він зможе зареєструватися знову.`)) {
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const res = await fetch(`/api/admin/users?userId=${person.id}`, {
        method: "DELETE",
        credentials: "include",
      });
      const data = (await res.json()) as { error?: string; users?: Person[] };
      if (!res.ok) {
        setError(data.error || "Не вдалося видалити користувача.");
        return;
      }
      if (data.users) setUsers(data.users);
      setNotice("Користувача видалено.");
    } catch {
      setError("Немає зв’язку з сервером.");
    } finally {
      setBusy(false);
    }
  }

  const custom = roles.filter((role) => !role.builtin);

  return (
    <div className="space-y-8">
      {error ? <p className="text-sm text-[#ff8a80]" role="alert">{error}</p> : null}
      {notice ? <p className="text-sm text-[#7dffa1]" role="status">{notice}</p> : null}

      <section className="space-y-3">
        <h3 className="text-base font-extrabold text-[var(--mc-text)]">Системні ролі</h3>
        <div className="grid gap-2 sm:grid-cols-2">
          {roles.filter((role) => role.builtin).map((role) => (
            <article key={role.slug} className="rounded-lg border border-white/10 bg-black/25 p-3">
              <p className="text-sm font-bold text-[var(--mc-text)]">{role.label}</p>
              <p className="mt-1 text-xs leading-relaxed text-[var(--mc-text-muted)]">
                {role.slug === "economist"
                  ? "Налаштовує курс і ліміт обмінника та погоджує заявки."
                  : role.slug === "admin"
                    ? "Повний доступ і створення нових ролей."
                    : role.slug === "wiki_editor"
                      ? "Вікі і розподіл гравців."
                      : "Без доступу до керування."}
              </p>
            </article>
          ))}
        </div>
      </section>

      <section className="space-y-3 rounded-lg border border-white/10 bg-black/20 p-3 sm:p-4">
        <h3 className="text-base font-extrabold text-[var(--mc-text)]">Нова роль</h3>
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="text-xs font-bold uppercase tracking-wider text-[var(--mc-text-subtle)]">
            Назва
            <input
              value={label}
              onChange={(event) => setLabel(event.target.value)}
              placeholder="Нічний модератор"
              className="lc-focus-ring mt-1 w-full rounded-md border border-white/15 bg-black/40 px-3 py-2 text-sm font-normal normal-case tracking-normal text-[var(--mc-text)]"
            />
          </label>
          <label className="text-xs font-bold uppercase tracking-wider text-[var(--mc-text-subtle)]">
            Код
            <input
              value={slug}
              onChange={(event) => setSlug(event.target.value.toLowerCase().replace(/[^a-z0-9_]/g, "").slice(0, 32))}
              placeholder="night_mod"
              className="lc-focus-ring mt-1 w-full rounded-md border border-white/15 bg-black/40 px-3 py-2 text-sm font-normal normal-case tracking-normal text-[var(--mc-text)]"
            />
          </label>
        </div>
        <PermissionGrid
          groups={groups}
          selected={draftPerms}
          onToggle={(id, on) => setDraftPerms((prev) => toggle(prev, id, on))}
        />
        <button
          type="button"
          disabled={busy}
          onClick={() => void create()}
          className="lc-focus-ring mc-btn-primary min-h-11 w-full px-4 text-sm disabled:opacity-50 sm:w-auto"
        >
          Створити роль
        </button>
      </section>

      {custom.length > 0 ? (
        <section className="space-y-3">
          <h3 className="text-base font-extrabold text-[var(--mc-text)]">Власні ролі</h3>
          {custom.map((role) => (
            <article key={role.slug} className="space-y-3 rounded-lg border border-white/10 p-3 sm:p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-bold text-[var(--mc-text)]">
                  {role.label} <span className="font-normal text-[var(--mc-text-muted)]">· {role.slug}</span>
                </p>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void removeRole(role.slug)}
                  className="text-xs font-bold text-[#ff8a80] disabled:opacity-50"
                >
                  Видалити
                </button>
              </div>
              <PermissionGrid
                groups={groups}
                selected={edits[role.slug] ?? role.permissions}
                onToggle={(id, on) =>
                  setEdits((prev) => ({
                    ...prev,
                    [role.slug]: toggle(prev[role.slug] ?? role.permissions, id, on),
                  }))
                }
              />
              <button
                type="button"
                disabled={busy}
                onClick={() => void saveRole(role.slug)}
                className="lc-focus-ring mc-btn-secondary min-h-10 px-4 text-xs disabled:opacity-50"
              >
                Зберегти дозволи
              </button>
            </article>
          ))}
        </section>
      ) : null}

      <section className="space-y-2">
        <h3 className="text-base font-extrabold text-[var(--mc-text)]">Гравці</h3>
        <ul className="space-y-2">
          {users.map((person) => {
            const name = person.game_nickname || person.username;
            return (
              <li
                key={person.id}
                className="flex flex-col gap-2 rounded-lg border border-white/10 px-3 py-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold text-[var(--mc-text)]">{name}</p>
                  {person.game_nickname ? (
                    <p className="truncate text-[11px] text-[var(--mc-text-muted)]">{person.username}</p>
                  ) : null}
                </div>
                <label className="sr-only" htmlFor={`role-${person.id}`}>
                  Роль {name}
                </label>
                <div className="flex w-full items-center gap-2 sm:w-auto">
                  <select
                    id={`role-${person.id}`}
                    value={person.role}
                    disabled={busy}
                    onChange={(event) => void assign(person.id, event.target.value)}
                    className="lc-focus-ring w-full rounded-md border border-white/15 bg-black/40 px-2 py-2 text-sm text-[var(--mc-text)] sm:w-52"
                  >
                    {roles.map((role) => (
                      <option key={role.slug} value={role.slug}>
                        {role.label}
                      </option>
                    ))}
                    {roles.some((role) => role.slug === person.role) ? null : (
                      <option value={person.role}>{person.role}</option>
                    )}
                  </select>
                  {person.id !== actorId &&
                  !isSuperAdminNick(person.game_nickname) &&
                  !isSuperAdminNick(person.username) ? (
                    <button
                      type="button"
                      disabled={busy}
                      aria-label={`Видалити ${name}`}
                      onClick={() => void removeUser(person)}
                      className="lc-focus-ring inline-flex size-10 shrink-0 items-center justify-center rounded-md border border-white/15 text-[#ff8a80] hover:bg-[#ff8a80]/10 disabled:opacity-50"
                    >
                      <Trash2 className="size-4" aria-hidden />
                    </button>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}

function PermissionGrid({
  groups,
  selected,
  onToggle,
}: {
  groups: [string, Permission[]][];
  selected: string[];
  onToggle: (id: string, on: boolean) => void;
}) {
  return (
    <div className="space-y-3">
      {groups.map(([group, items]) => (
        <div key={group}>
          <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-[var(--mc-text-subtle)]">{group}</p>
          <div className="mt-1.5 grid gap-1.5 sm:grid-cols-2">
            {items.map((permission) => {
              const on = selected.includes(permission.id);
              return (
                <label
                  key={permission.id}
                  className="flex min-h-11 cursor-pointer items-start gap-2 rounded-md border border-white/10 bg-black/25 px-2.5 py-2"
                >
                  <input
                    type="checkbox"
                    checked={on}
                    onChange={(event) => onToggle(permission.id, event.target.checked)}
                    className="mt-0.5"
                  />
                  <span>
                    <span className="block text-sm font-semibold text-[var(--mc-text)]">{permission.label}</span>
                    <span className="block text-[11px] text-[var(--mc-text-muted)]">{permission.hint}</span>
                  </span>
                </label>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

/** Дозволи, які адміністратор може видати власній ролі. */
export const SITE_PERMISSIONS = [
  { id: "faq", group: "Сайт", label: "FAQ", hint: "Питання і відповіді" },
  { id: "apply", group: "Сайт", label: "Анкета", hint: "Текст і питання анкети" },
  { id: "apply.review", group: "Сайт", label: "Заявки анкет", hint: "Перегляд поданих анкет" },
  { id: "connect", group: "Сайт", label: "Підключення", hint: "Адреси Java і Bedrock" },
  { id: "support", group: "Сайт", label: "Підтримка", hint: "Товари і опис підтримки" },
  { id: "voting", group: "Сайт", label: "Голосування", hint: "Посилання на каталоги" },
  { id: "proposals", group: "Світ", label: "Пропозиції", hint: "Голосування гравців" },
  { id: "wiki", group: "Світ", label: "Вікі", hint: "Сторінки і розділи" },
  { id: "roster", group: "Світ", label: "Розподіл гравців", hint: "Групи учасників" },
  { id: "exchange.settings", group: "Економіка", label: "Обмінник", hint: "Курс і місячний ліміт" },
  { id: "exchange.approve", group: "Економіка", label: "Погодження обміну", hint: "Одобрення заявок на релікти" },
] as const;

export type SitePermission = (typeof SITE_PERMISSIONS)[number]["id"];

/** Керування ролями лишається в адміністратора і не видається новим ролям. */
export const ROLES_PERMISSION = "roles.manage";

const PERMISSION_IDS = new Set<string>([
  ...SITE_PERMISSIONS.map((item) => item.id),
  ROLES_PERMISSION,
]);

const PANEL_IDS = new Set<string>(
  SITE_PERMISSIONS.filter((item) => item.id !== "exchange.approve").map((item) => item.id),
);
PANEL_IDS.add(ROLES_PERMISSION);

export function isSitePermission(value: string): value is SitePermission {
  return SITE_PERMISSIONS.some((item) => item.id === value);
}

export function roleSlug(raw: unknown): string {
  const value = String(raw ?? "")
    .toLowerCase()
    .trim();
  if (/^[a-z][a-z0-9_]{0,31}$/.test(value)) return value;
  return "user";
}

export function builtinRolePermissions(slug: string): string[] | null {
  if (slug === "admin") return [...PERMISSION_IDS];
  if (slug === "wiki_editor") return ["wiki", "roster"];
  if (slug === "economist") return ["exchange.settings", "exchange.approve"];
  if (slug === "user") return [];
  return null;
}

export function isBuiltinRole(slug: string): boolean {
  return builtinRolePermissions(slug) != null;
}

export function canOpenAdminPanel(permissions: Iterable<string>): boolean {
  for (const permission of permissions) {
    if (PANEL_IDS.has(permission)) return true;
  }
  return false;
}

export function sanitizeGrantablePermissions(raw: unknown): SitePermission[] {
  if (!Array.isArray(raw)) return [];
  const out: SitePermission[] = [];
  for (const item of raw) {
    if (typeof item === "string" && isSitePermission(item) && !out.includes(item)) {
      out.push(item);
    }
  }
  return out;
}

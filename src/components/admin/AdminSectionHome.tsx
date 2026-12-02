"use client";

import type { LucideIcon } from "lucide-react";
import {
  ArrowLeftRight,
  BookOpen,
  Cable,
  ChevronRight,
  ClipboardList,
  FileText,
  Heart,
  Inbox,
  Shield,
  ThumbsUp,
  Users,
  Vote,
} from "lucide-react";
import { cn } from "@/lib/utils";

export type AdminSectionId =
  | "faq"
  | "apply"
  | "apply-apps"
  | "connect"
  | "support"
  | "voting"
  | "proposals"
  | "wiki"
  | "roster"
  | "exchange"
  | "admins";

type Section = {
  id: AdminSectionId;
  permission: string;
  group: string;
  title: string;
  hint: string;
  Icon: LucideIcon;
};

export const ADMIN_SECTIONS: Section[] = [
  { id: "faq", permission: "faq", group: "Сайт", title: "FAQ", hint: "Питання і відповіді", Icon: BookOpen },
  { id: "apply", permission: "apply", group: "Сайт", title: "Анкета", hint: "Текст і питання", Icon: ClipboardList },
  { id: "apply-apps", permission: "apply.review", group: "Сайт", title: "Заявки анкет", hint: "Подані анкети", Icon: Inbox },
  { id: "connect", permission: "connect", group: "Сайт", title: "Підключення", hint: "Java і Bedrock", Icon: Cable },
  { id: "support", permission: "support", group: "Сайт", title: "Підтримка", hint: "Товари і опис", Icon: Heart },
  { id: "voting", permission: "voting", group: "Сайт", title: "Голосування", hint: "Каталоги сервера", Icon: ThumbsUp },
  { id: "wiki", permission: "wiki", group: "Світ", title: "Вікі", hint: "Сторінки і розділи", Icon: FileText },
  { id: "roster", permission: "roster", group: "Світ", title: "Гравці", hint: "Розподіл по групах", Icon: Users },
  { id: "proposals", permission: "proposals", group: "Світ", title: "Пропозиції", hint: "Голосування гравців", Icon: Vote },
  { id: "exchange", permission: "exchange.settings", group: "Економіка", title: "Обмінник", hint: "Курс і ліміт реліктів", Icon: ArrowLeftRight },
  { id: "admins", permission: "roles.manage", group: "Доступ", title: "Ролі", hint: "Ролі, дозволи, гравці", Icon: Shield },
];

const GROUP_ORDER = ["Сайт", "Світ", "Економіка", "Доступ"];

export function AdminSectionHome({
  permissions,
  onOpen,
}: {
  permissions: string[];
  onOpen: (id: AdminSectionId) => void;
}) {
  const allowed = new Set(permissions);
  const visible = ADMIN_SECTIONS.filter((section) => allowed.has(section.permission));
  const groups = GROUP_ORDER.map((group) => ({
    group,
    items: visible.filter((section) => section.group === group),
  })).filter((group) => group.items.length > 0);

  return (
    <div className="space-y-6">
      {groups.map((group) => (
        <section key={group.group}>
          <h2 className="mb-2 px-0.5 text-[11px] font-bold uppercase tracking-[0.16em] text-[var(--mc-text-subtle)]">
            {group.group}
          </h2>
          <div className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-3 xl:grid-cols-4">
            {group.items.map((section) => (
              <button
                key={section.id}
                type="button"
                onClick={() => onOpen(section.id)}
                className={cn(
                  "lc-focus-ring group flex min-h-[7.25rem] flex-col items-start rounded-lg border border-white/10 bg-black/30 p-3 text-left transition",
                  "hover:-translate-y-0.5 hover:border-[#ffd54f]/35 hover:bg-black/45",
                  "sm:min-h-[8rem] sm:p-4",
                )}
              >
                <span className="inline-flex size-9 items-center justify-center rounded-md border border-[#ffd54f]/25 bg-[#ffd54f]/10 text-[#ffd54f]">
                  <section.Icon className="size-4" aria-hidden />
                </span>
                <span className="mt-3 text-sm font-extrabold text-[var(--mc-text)] sm:text-base">
                  {section.title}
                </span>
                <span className="mt-0.5 line-clamp-2 text-xs leading-relaxed text-[var(--mc-text-muted)]">
                  {section.hint}
                </span>
                <ChevronRight className="mt-auto size-4 translate-y-1 text-[var(--mc-text-subtle)] transition group-hover:translate-x-0.5 group-hover:text-[#ffd54f]" aria-hidden />
              </button>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

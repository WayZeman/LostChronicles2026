import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import {
  authRequiredPath,
  getSessionUserIdFromCookies,
} from "@/lib/auth-session";
import { actorCanOpenAdmin } from "@/lib/site-roles";
import { AdminPanelClient } from "./admin-panel-client";

export const metadata: Metadata = {
  title: "Керування сайтом",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  const userId = await getSessionUserIdFromCookies();
  if (!userId) {
    redirect(authRequiredPath("/admin"));
  }
  if (!(await actorCanOpenAdmin(userId))) {
    redirect("/");
  }

  return (
    <Suspense
      fallback={
        <main className="site-container mx-auto w-full max-w-3xl px-3 py-12 text-sm text-[var(--mc-text-muted)]">
          Завантаження…
        </main>
      }
    >
      <AdminPanelClient />
    </Suspense>
  );
}

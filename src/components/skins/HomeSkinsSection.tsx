import Link from "next/link";
import { Images, Plus, Upload } from "lucide-react";
import { HomeSkinShowcase } from "@/components/skins/HomeSkinShowcase";
import { lcGlassPanelClass } from "@/components/site/lc-glass-panel";
import { authRequiredPath } from "@/lib/auth-paths";
import { getSessionUserIdFromCookies } from "@/lib/auth-session";
import { getLatestSkinForUser } from "@/lib/skins";
import { cn } from "@/lib/utils";

const STEVE_SKIN = "/skins/steve.png";

export async function HomeSkinsSection() {
  const userId = await getSessionUserIdFromCookies();

  let skinUrl = STEVE_SKIN;
  let slim = false;
  let caption = "Стів";

  if (userId) {
    try {
      const mine = await getLatestSkinForUser(userId);
      if (mine?.png_data) {
        skinUrl = mine.png_data;
        slim = mine.model_type === "slim";
        caption = mine.title;
      }
    } catch {
      skinUrl = STEVE_SKIN;
    }
  }

  const addHref = userId
    ? "/skins/new?import=1"
    : authRequiredPath("/skins/new?import=1");
  const createHref = userId ? "/skins/new" : authRequiredPath("/skins/new");

  return (
    <section
      className={cn(
        lcGlassPanelClass,
        "lc-interactive-panel-static am-reveal am-delay-1 mt-10 md:mt-14",
      )}
      aria-labelledby="skins-heading"
    >
      <h2 id="skins-heading" className="lc-section-title text-center text-lg md:text-xl">
        Скін
      </h2>

      <div className="mx-auto mt-4 grid w-full max-w-3xl grid-cols-1 items-center gap-3 sm:mt-5 sm:grid-cols-2 sm:gap-8">
        <nav
          className="order-2 mx-auto flex w-full max-w-[15.5rem] flex-col gap-2 sm:order-1"
          aria-label="Дії зі скінами"
        >
          <Link
            href={addHref}
            className="lc-focus-ring lc-btn-accent inline-flex min-h-11 items-center justify-center gap-2 px-4 text-sm"
          >
            <Upload className="size-4" aria-hidden />
            Додати скін
          </Link>
          <Link
            href={createHref}
            className="lc-focus-ring mc-btn-secondary inline-flex min-h-11 items-center justify-center gap-2 px-4 text-sm"
          >
            <Plus className="size-4" aria-hidden />
            Створити скін
          </Link>
          <Link
            href="/skins"
            className="lc-focus-ring mc-btn-secondary inline-flex min-h-11 items-center justify-center gap-2 px-4 text-sm"
          >
            <Images className="size-4" aria-hidden />
            База скінів
          </Link>
        </nav>

        <div className="order-1 sm:order-2">
          <HomeSkinShowcase skinUrl={skinUrl} slim={slim} caption={caption} />
        </div>
      </div>
    </section>
  );
}

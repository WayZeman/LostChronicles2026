import type { Metadata } from "next";

import { RelicExchange } from "@/components/wiki/RelicExchange";
import { WikiContentFrame } from "@/components/wiki/WikiContentFrame";
import {
  lcPageContainerClass,
  lcPageMainClass,
} from "@/components/site/lc-page-shell";
import { buildLcPageMetadata } from "@/lib/seo";

export const metadata: Metadata = buildLcPageMetadata({
  title: "Обмінник реліктів",
  description:
    "Обмін діамантової руди на релікти Lost Chronicles. Курс 4 до 1, до 30 реліктів на місяць.",
  path: "/wiki/exchange",
});

export default function WikiExchangePage() {
  return (
    <main className={lcPageMainClass}>
      <div className={lcPageContainerClass}>
        <WikiContentFrame>
          <RelicExchange />
        </WikiContentFrame>
      </div>
    </main>
  );
}

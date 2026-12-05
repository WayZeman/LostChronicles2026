"use client";

import dynamic from "next/dynamic";

const SkinViewer3D = dynamic(
  () =>
    import("@/components/skins/SkinViewer3D").then((m) => m.SkinViewer3D),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-full w-full items-center justify-center text-sm text-[var(--mc-ink-subtle)]">
        Завантаження скіна…
      </div>
    ),
  },
);

type Props = {
  skinUrl: string;
  slim?: boolean;
  caption: string;
};

export function HomeSkinShowcase({ skinUrl, slim = false, caption }: Props) {
  return (
    <figure className="mx-auto flex w-full max-w-[16rem] flex-col items-center">
      <div className="relative h-[19rem] w-full sm:h-[21rem]">
        <div
          aria-hidden
          className="pointer-events-none absolute bottom-[11%] left-1/2 h-7 w-[58%] -translate-x-1/2 rounded-[100%] bg-black/40 blur-md"
        />
        <SkinViewer3D
          skinUrl={skinUrl}
          slim={slim}
          fill
          transparent
          cyclePoses
          animate
          animationSpeed={0.85}
          enableRotate
          enableZoom={false}
          enablePan={false}
          zoom={0.9}
          className="relative h-full w-full"
        />
      </div>
      <figcaption className="text-center text-sm font-semibold tracking-wide text-[var(--mc-text)]">
        {caption}
      </figcaption>
    </figure>
  );
}

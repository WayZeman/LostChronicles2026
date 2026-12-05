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
    <figure className="flex w-full flex-col items-center">
      <div className="h-[22rem] w-full max-w-[16rem] sm:h-[26rem] sm:max-w-[18rem]">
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
          zoom={0.86}
          className="h-full w-full"
        />
      </div>
      <figcaption className="mt-2 text-center text-sm text-[var(--mc-ink-subtle)]">
        {caption}
        <span className="mt-0.5 block text-xs text-[var(--mc-text-muted)]">
          Потягни, щоб оглянути
        </span>
      </figcaption>
    </figure>
  );
}

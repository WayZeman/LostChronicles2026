"use client";

import { useEffect, useRef } from "react";
import { readClientNetworkHints } from "@/lib/client-network";

type Flake = {
  x: number;
  y: number;
  r: number;
  vy: number;
  sway: number;
  phase: number;
  alpha: number;
};

function makeFlake(w: number, h: number, scattered: boolean): Flake {
  const big = Math.random() < 0.18;
  const r = big ? 2.4 + Math.random() * 1.8 : 1.15 + Math.random() * 1.35;
  return {
    x: Math.random() * w,
    y: scattered ? Math.random() * h : -r - Math.random() * 24,
    r,
    vy: 0.28 + Math.random() * 0.72 + r * 0.12,
    sway: 0.35 + Math.random() * 0.9,
    phase: Math.random() * Math.PI * 2,
    alpha: big ? 0.82 + Math.random() * 0.18 : 0.62 + Math.random() * 0.32,
  };
}

/**
 * Сніг як у KoiArt: дрібні пластівці на весь екран і замет уздовж нижнього краю.
 * Не перехоплює кліки.
 */
export function FallingSnow() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const { saveData, effectiveType } = readClientNetworkHints();
    if (saveData || effectiveType === "slow-2g" || effectiveType === "2g") return;

    const ctx = canvas.getContext("2d", { alpha: true });
    if (!ctx) return;

    const flakes: Flake[] = [];
    let frame = 0;
    let running = true;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = window.innerWidth;
      const h = window.innerHeight;
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const target = Math.round(Math.min(160, Math.max(70, (w * h) / 9000)));
      while (flakes.length < target) flakes.push(makeFlake(w, h, true));
      if (flakes.length > target) flakes.length = target;
    };

    const tick = () => {
      if (!running) return;
      const w = window.innerWidth;
      const h = window.innerHeight;
      ctx.clearRect(0, 0, w, h);
      for (const flake of flakes) {
        flake.phase += 0.012;
        flake.y += flake.vy;
        flake.x += Math.sin(flake.phase) * flake.sway * 0.35;
        if (flake.y - flake.r > h) {
          flake.y = -flake.r - 4;
          flake.x = Math.random() * w;
        } else if (flake.x < -12) {
          flake.x = w + 6;
        } else if (flake.x > w + 12) {
          flake.x = -6;
        }
        ctx.beginPath();
        ctx.fillStyle = `rgba(255,255,255,${flake.alpha})`;
        ctx.arc(flake.x, flake.y, flake.r, 0, Math.PI * 2);
        ctx.fill();
      }
      frame = requestAnimationFrame(tick);
    };

    const onVisibility = () => {
      if (document.hidden) {
        running = false;
        cancelAnimationFrame(frame);
        return;
      }
      if (!running) {
        running = true;
        frame = requestAnimationFrame(tick);
      }
    };

    resize();
    frame = requestAnimationFrame(tick);
    window.addEventListener("resize", resize);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      running = false;
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", resize);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  return (
    <div
      className="pointer-events-none fixed inset-0 z-[10050]"
      aria-hidden
    >
      <canvas ref={ref} className="block h-full w-full" />
      <svg
        className="absolute inset-x-0 bottom-0 h-8 w-full sm:h-9"
        viewBox="0 0 1440 72"
        preserveAspectRatio="none"
      >
        <path
          fill="rgba(255,255,255,0.55)"
          d="M0 40c70-16 120 8 190-2 80-12 110 14 190 4 70-8 120 16 200 6 90-12 130 10 210 0 80-10 140 14 220 2 70-10 130 12 210 0 80-14 150 8 220-2v24H0Z"
        />
        <path
          fill="#f4f7fb"
          d="M0 50c60-10 110 8 180 0 80-10 120 12 200 2 70-8 130 12 210 4 90-10 140 8 220 0 80-8 150 10 230 2 70-8 140 6 200-2 80-10 150 4 200-2v18H0Z"
        />
      </svg>
    </div>
  );
}

/**
 * 3-Zone Editorial Interactive Parallax Backdrop for KairosBy (Hero & Story sections).
 * Separates three distinct visual planes on desktop without harsh cuts or muddy overlap:
 *   - Zone 1 (Left lane): Morning apothecary still-life framed on the left margin.
 *   - Zone 2 (Center interactive lane): Clean editorial canvas with GPU spring circadian arcs.
 *   - Zone 3 (Right lane): Calm evening/paper still-life framed on the right margin.
 */
"use client";

import { memo, useEffect, useRef, type PointerEvent, type ReactNode, type TouchEvent } from "react";
import { motion, useMotionValue, useReducedMotion, useSpring, useTransform } from "motion/react";

const SPRING_CONFIG = { stiffness: 85, damping: 24, mass: 0.8 };

export const InteractiveHeroBackdrop = memo(function InteractiveHeroBackdrop({
  children,
  leftImageSrc = "/art/hero-zone-1.jpg",
  rightImageSrc = "/art/hero-zone-2.jpg",
  variant = "hero",
}: {
  children: ReactNode;
  leftImageSrc?: string;
  rightImageSrc?: string;
  variant?: "hero" | "story";
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const rectRef = useRef<DOMRect | null>(null);
  const prefersReduced = useReducedMotion();

  useEffect(() => {
    const invalidateRect = () => {
      rectRef.current = null;
    };
    window.addEventListener("resize", invalidateRect, { passive: true });
    window.addEventListener("scroll", invalidateRect, { passive: true });
    return () => {
      window.removeEventListener("resize", invalidateRect);
      window.removeEventListener("scroll", invalidateRect);
    };
  }, []);

  const refreshRect = () => {
    if (containerRef.current) {
      rectRef.current = containerRef.current.getBoundingClientRect();
    }
  };

  const rawX = useMotionValue(0);
  const rawY = useMotionValue(0);
  const smoothX = useSpring(rawX, SPRING_CONFIG);
  const smoothY = useSpring(rawY, SPRING_CONFIG);

  const leftX = useTransform(smoothX, [-0.5, 0.5], prefersReduced ? [0, 0] : [-12, 12]);
  const leftY = useTransform(smoothY, [-0.5, 0.5], prefersReduced ? [0, 0] : [-10, 10]);

  const rightX = useTransform(smoothX, [-0.5, 0.5], prefersReduced ? [0, 0] : [14, -14]);
  const rightY = useTransform(smoothY, [-0.5, 0.5], prefersReduced ? [0, 0] : [-10, 10]);

  const centerAuraX = useTransform(smoothX, [-0.5, 0.5], prefersReduced ? [0, 0] : [-38, 38]);
  const centerAuraY = useTransform(smoothY, [-0.5, 0.5], prefersReduced ? [0, 0] : [-28, 28]);

  const centerRingX = useTransform(smoothX, [-0.5, 0.5], prefersReduced ? [0, 0] : [26, -26]);
  const centerRingY = useTransform(smoothY, [-0.5, 0.5], prefersReduced ? [0, 0] : [20, -20]);

  const updatePointer = (clientX: number, clientY: number) => {
    if (prefersReduced) return;
    const rect = rectRef.current ?? containerRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return;
    rectRef.current = rect;
    const nx = Math.max(-0.5, Math.min(0.5, (clientX - rect.left) / rect.width - 0.5));
    const ny = Math.max(-0.5, Math.min(0.5, (clientY - rect.top) / rect.height - 0.5));
    rawX.set(nx);
    rawY.set(ny);
  };

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    updatePointer(e.clientX, e.clientY);
  };

  const handleTouchMove = (e: TouchEvent<HTMLDivElement>) => {
    const touch = e.touches[0];
    if (touch) updatePointer(touch.clientX, touch.clientY);
  };

  const handleReset = () => {
    rectRef.current = null;
    rawX.set(0);
    rawY.set(0);
  };

  return (
    <div
      ref={containerRef}
      onPointerEnter={refreshRect}
      onPointerMove={handlePointerMove}
      onTouchMove={handleTouchMove}
      onPointerLeave={handleReset}
      className="relative overflow-hidden"
    >
      {/* Zone 1: Left Editorial Lane (bounded xl+ lane, feathered softly on all 4 edges) */}
      <motion.div
        aria-hidden="true"
        style={{
          x: leftX,
          y: leftY,
          maskImage:
            "linear-gradient(to bottom, transparent 0%, rgba(0,0,0,1) 14%, rgba(0,0,0,1) 86%, transparent 100%)",
          WebkitMaskImage:
            "linear-gradient(to bottom, transparent 0%, rgba(0,0,0,1) 14%, rgba(0,0,0,1) 86%, transparent 100%)",
        }}
        className={
          variant === "story"
            ? "pointer-events-none absolute top-10 bottom-10 left-0 z-0 hidden w-[22vw] max-w-[380px] overflow-hidden select-none will-change-transform xl:block"
            : "pointer-events-none absolute top-6 bottom-6 left-0 z-0 hidden w-[22vw] max-w-[380px] overflow-hidden select-none will-change-transform xl:block"
        }
      >
        <img
          src={leftImageSrc}
          alt=""
          className={
            variant === "story"
              ? "size-full object-cover object-center opacity-70"
              : "size-full object-cover object-center opacity-80"
          }
          style={{
            maskImage:
              "linear-gradient(to right, rgba(0,0,0,0.9) 0%, rgba(0,0,0,0.55) 56%, rgba(0,0,0,0) 100%)",
            WebkitMaskImage:
              "linear-gradient(to right, rgba(0,0,0,0.9) 0%, rgba(0,0,0,0.55) 56%, rgba(0,0,0,0) 100%)",
          }}
        />
      </motion.div>

      {/* Zone 2: Dedicated Center Interactive Circadian Plane (clear separation from side wings) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 left-1/2 z-0 w-full max-w-4xl -translate-x-1/2 overflow-hidden select-none"
      >
        <motion.div
          style={{ x: centerAuraX, y: centerAuraY }}
          className={
            variant === "story"
              ? "absolute top-[10%] left-1/2 size-[460px] -translate-x-1/2 rounded-full opacity-75 blur-2xl will-change-transform sm:size-[580px]"
              : "absolute top-[4%] left-1/2 size-[420px] -translate-x-1/2 rounded-full opacity-75 blur-2xl will-change-transform sm:size-[540px]"
          }
        >
          <div
            className="size-full rounded-full"
            style={{
              background:
                "radial-gradient(circle at 50% 44%, color-mix(in oklch, var(--accent-primary) 16%, transparent) 0%, color-mix(in oklch, var(--block-manana) 12%, transparent) 44%, transparent 74%)",
            }}
          />
        </motion.div>

        <motion.svg
          style={{ x: centerRingX, y: centerRingY }}
          viewBox="0 0 520 320"
          fill="none"
          className={
            variant === "story"
              ? "absolute top-[8%] left-1/2 size-[340px] -translate-x-1/2 text-accent-primary/16 will-change-transform sm:size-[500px]"
              : "absolute top-[2%] left-1/2 size-[320px] -translate-x-1/2 text-accent-primary/15 will-change-transform sm:size-[460px]"
          }
        >
          <circle cx="260" cy="160" r="142" stroke="currentColor" strokeWidth="1.1" strokeDasharray="5 8" />
          <circle cx="260" cy="160" r="98" stroke="currentColor" strokeWidth="1.1" />
          <path d="M260 64V160L322 198" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          <circle cx="378" cy="118" r="12" stroke="currentColor" strokeWidth="1.1" />
          <circle cx="144" cy="206" r="9" stroke="currentColor" strokeWidth="1.1" />
        </motion.svg>
      </div>

      {/* Zone 3: Right Editorial Lane (bounded xl+ lane, symmetrical feathering on all 4 edges) */}
      <motion.div
        aria-hidden="true"
        style={{
          x: rightX,
          y: rightY,
          maskImage:
            "linear-gradient(to bottom, transparent 0%, rgba(0,0,0,1) 14%, rgba(0,0,0,1) 86%, transparent 100%)",
          WebkitMaskImage:
            "linear-gradient(to bottom, transparent 0%, rgba(0,0,0,1) 14%, rgba(0,0,0,1) 86%, transparent 100%)",
        }}
        className={
          variant === "story"
            ? "pointer-events-none absolute top-10 right-0 bottom-10 z-0 hidden w-[22vw] max-w-[380px] overflow-hidden select-none will-change-transform xl:block"
            : "pointer-events-none absolute top-6 right-0 bottom-6 z-0 hidden w-[22vw] max-w-[380px] overflow-hidden select-none will-change-transform xl:block"
        }
      >
        <img
          src={rightImageSrc}
          alt=""
          className={
            variant === "story"
              ? "size-full object-cover object-center opacity-70"
              : "size-full object-cover object-center opacity-80"
          }
          style={{
            maskImage:
              "linear-gradient(to left, rgba(0,0,0,0.9) 0%, rgba(0,0,0,0.55) 56%, rgba(0,0,0,0) 100%)",
            WebkitMaskImage:
              "linear-gradient(to left, rgba(0,0,0,0.9) 0%, rgba(0,0,0,0.55) 56%, rgba(0,0,0,0) 100%)",
          }}
        />
      </motion.div>

      {/* Foreground Content */}
      <div className="relative z-10">{children}</div>
    </div>
  );
});

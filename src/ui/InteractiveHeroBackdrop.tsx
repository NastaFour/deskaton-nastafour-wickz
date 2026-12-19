/**
 * Organic 3-Zone Torn-Paper Parallax Backdrop with a CSS 3D Circadian Centerpiece.
 * Renders desktop-only (lg+, >=1024px) CSS background wings carved by jagged torn-paper SVG deckle edges
 * (zero mobile image download) flanking a true preserve-3d interactive circadian dial in Zone 2.
 */
"use client";

import { memo, useEffect, useId, useRef, type PointerEvent, type ReactNode, type TouchEvent } from "react";
import {
  motion,
  useMotionValue,
  useReducedMotion,
  useScroll,
  useSpring,
  useTransform,
} from "motion/react";

const POINTER_SPRING = { stiffness: 90, damping: 24, mass: 0.85 };

// Asymmetric hand-torn vertical deckle paths (canvas side = x:100, photo side = jagged left edge).
const TORN_PATH_HERO_LEFT =
  "M100 0 L100 1000 L44 1000 L22 938 L56 878 L16 812 L48 756 L66 704 L18 642 L62 586 L42 528 L76 472 L24 416 L58 358 L14 298 L54 236 L26 178 L64 118 L34 58 L52 0 Z";
const TORN_EDGE_HERO_LEFT =
  "M44 1000 L22 938 L56 878 L16 812 L48 756 L66 704 L18 642 L62 586 L42 528 L76 472 L24 416 L58 358 L14 298 L54 236 L26 178 L64 118 L34 58 L52 0";

const TORN_PATH_HERO_RIGHT =
  "M0 0 L0 1000 L56 1000 L30 944 L72 882 L44 824 L82 764 L32 700 L64 636 L18 574 L58 516 L78 456 L28 394 L62 332 L22 272 L70 212 L38 154 L76 92 L48 38 L62 0 Z";
const TORN_EDGE_HERO_RIGHT =
  "M56 1000 L30 944 L72 882 L44 824 L82 764 L32 700 L64 636 L18 574 L58 516 L78 456 L28 394 L62 332 L22 272 L70 212 L38 154 L76 92 L48 38 L62 0";

const TORN_PATH_STORY_LEFT =
  "M100 0 L100 1000 L60 1000 L30 924 L74 848 L22 778 L64 708 L36 638 L78 566 L20 494 L58 424 L14 352 L68 278 L34 206 L72 136 L26 68 L58 0 Z";
const TORN_EDGE_STORY_LEFT =
  "M60 1000 L30 924 L74 848 L22 778 L64 708 L36 638 L78 566 L20 494 L58 424 L14 352 L68 278 L34 206 L72 136 L26 68 L58 0";

const TORN_PATH_STORY_RIGHT =
  "M0 0 L0 1000 L42 1000 L76 918 L28 842 L68 770 L18 696 L58 622 L82 552 L34 478 L72 406 L24 334 L62 260 L16 190 L66 118 L34 52 L54 0 Z";
const TORN_EDGE_STORY_RIGHT =
  "M42 1000 L76 918 L28 842 L68 770 L18 696 L58 622 L82 552 L34 478 L72 406 L24 334 L62 260 L16 190 L66 118 L34 52 L54 0";

const ORBITAL_NODES = [
  { label: "M", colorVar: "var(--block-manana)", angle: -52, radius: 184, z: 46 },
  { label: "D", colorVar: "var(--block-mediodia)", angle: 28, radius: 176, z: 36 },
  { label: "T", colorVar: "var(--block-tarde)", angle: 132, radius: 188, z: 52 },
  { label: "N", colorVar: "var(--block-noche)", angle: 215, radius: 174, z: 32 },
] as const;

export const InteractiveHeroBackdrop = memo(function InteractiveHeroBackdrop({
  children,
  variant = "hero",
}: {
  children: ReactNode;
  leftImageSrc?: string;
  rightImageSrc?: string;
  variant?: "hero" | "story";
}) {
  const uid = useId().replace(/:/g, "");
  const containerRef = useRef<HTMLDivElement>(null);
  const rectRef = useRef<DOMRect | null>(null);
  const prefersReduced = useReducedMotion();

  const { scrollYProgress } = useScroll({
    target: containerRef,
    offset: ["start end", "end start"],
  });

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
  const smoothX = useSpring(rawX, POINTER_SPRING);
  const smoothY = useSpring(rawY, POINTER_SPRING);

  const leftParallaxX = useTransform(smoothX, [-0.5, 0.5], prefersReduced ? [0, 0] : [-14, 10]);
  const leftParallaxY = useTransform(scrollYProgress, [0, 1], prefersReduced ? [0, 0] : [-26, 26]);

  const rightParallaxX = useTransform(smoothX, [-0.5, 0.5], prefersReduced ? [0, 0] : [14, -10]);
  const rightParallaxY = useTransform(scrollYProgress, [0, 1], prefersReduced ? [0, 0] : [26, -26]);

  const dialRotateY = useTransform(smoothX, [-0.5, 0.5], prefersReduced ? [0, 0] : [-18, 18]);
  const dialRotateX = useTransform(smoothY, [-0.5, 0.5], prefersReduced ? [0, 0] : [14, -14]);
  const dialScrollY = useTransform(scrollYProgress, [0, 1], prefersReduced ? [0, 0] : [-28, 34]);
  const dialScrollZ = useTransform(scrollYProgress, [0, 0.5, 1], prefersReduced ? [0, 0, 0] : [0, 26, -12]);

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

  const isStory = variant === "story";
  const leftWingClass = isStory ? "kairos-wing-story-left" : "kairos-wing-hero-left";
  const rightWingClass = isStory ? "kairos-wing-story-right" : "kairos-wing-hero-right";
  const leftTornPath = isStory ? TORN_PATH_STORY_LEFT : TORN_PATH_HERO_LEFT;
  const leftTornEdge = isStory ? TORN_EDGE_STORY_LEFT : TORN_EDGE_HERO_LEFT;
  const rightTornPath = isStory ? TORN_PATH_STORY_RIGHT : TORN_PATH_HERO_RIGHT;
  const rightTornEdge = isStory ? TORN_EDGE_STORY_RIGHT : TORN_EDGE_HERO_RIGHT;
  const ringGradId = `kairos-ring-grad-${uid}`;

  return (
    <div
      ref={containerRef}
      onPointerEnter={refreshRect}
      onPointerMove={handlePointerMove}
      onTouchMove={handleTouchMove}
      onPointerLeave={handleReset}
      className="relative overflow-x-clip"
    >
      {/* Zone 1: Left Torn-Paper Editorial Wing (CSS background-image lg+ only) */}
      <motion.div
        aria-hidden="true"
        style={{
          x: leftParallaxX,
          y: leftParallaxY,
          maskImage:
            "linear-gradient(to bottom, transparent 0%, rgba(0,0,0,1) 10%, rgba(0,0,0,1) 90%, transparent 100%)",
          WebkitMaskImage:
            "linear-gradient(to bottom, transparent 0%, rgba(0,0,0,1) 10%, rgba(0,0,0,1) 90%, transparent 100%)",
        }}
        className="pointer-events-none absolute -inset-y-6 left-0 z-0 hidden w-[24vw] max-w-[410px] select-none will-change-transform lg:block xl:w-[26vw]"
      >
        <div
          className={`${leftWingClass} size-full ${isStory ? "opacity-72" : "opacity-82"}`}
        />
        <svg
          viewBox="0 0 100 1000"
          preserveAspectRatio="none"
          className="kairos-paper-wing-shadow pointer-events-none absolute inset-y-0 -right-px h-full w-24"
        >
          <path d={leftTornEdge} fill="none" stroke="var(--surface-card)" strokeWidth="7" strokeLinejoin="round" />
          <path d={leftTornPath} fill="var(--surface-canvas)" />
          <path d={leftTornEdge} fill="none" stroke="var(--border-subtle)" strokeWidth="1.2" strokeLinejoin="round" opacity="0.85" />
        </svg>
      </motion.div>

      {/* Zone 2: True CSS 3D Perspective Circadian Centerpiece (no flattening filter/opacity on perspective parent) */}
      <div
        aria-hidden="true"
        className="kairos-3d-stage pointer-events-none absolute inset-x-0 top-0 z-0 flex h-full items-start justify-center overflow-visible select-none"
      >
        <motion.div
          style={{
            rotateX: dialRotateX,
            rotateY: dialRotateY,
            y: dialScrollY,
            z: dialScrollZ,
          }}
          className={
            isStory
              ? "kairos-3d-rig relative mt-14 size-[340px] sm:mt-16 sm:size-[480px] will-change-transform"
              : "kairos-3d-rig relative mt-2 size-[320px] sm:mt-4 sm:size-[460px] will-change-transform"
          }
        >
          {/* Ambient radial halo behind the 3D instrument */}
          <div
            className="absolute inset-4 rounded-full"
            style={{
              transform: "translateZ(-42px)",
              background:
                "radial-gradient(circle at 50% 48%, color-mix(in oklch, var(--accent-primary) 16%, transparent) 0%, color-mix(in oklch, var(--block-manana) 11%, transparent) 46%, transparent 74%)",
            }}
          />

          {/* Layer 1: Outer dashed compass ring (recessed plane) */}
          <svg
            viewBox="0 0 420 420"
            fill="none"
            className="kairos-orbit-slow absolute inset-0 size-full text-accent-primary/22 motion-reduce:animate-none"
            style={{ transform: "translateZ(-24px)" }}
          >
            <circle cx="210" cy="210" r="196" stroke="currentColor" strokeWidth="1.2" strokeDasharray="6 10" />
            <circle cx="210" cy="210" r="158" stroke="currentColor" strokeWidth="0.9" strokeDasharray="2 7" opacity="0.7" />
          </svg>

          {/* Layer 2: Translucent brushed-paper dial plate (mid plane) */}
          <svg
            viewBox="0 0 420 420"
            fill="none"
            className="absolute inset-0 size-full"
            style={{ transform: "translateZ(0px)" }}
          >
            <defs>
              <linearGradient id={ringGradId} x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="var(--block-manana)" stopOpacity="0.24" />
                <stop offset="35%" stopColor="var(--accent-primary)" stopOpacity="0.22" />
                <stop offset="70%" stopColor="var(--block-tarde)" stopOpacity="0.20" />
                <stop offset="100%" stopColor="var(--block-noche)" stopOpacity="0.24" />
              </linearGradient>
            </defs>
            <circle cx="210" cy="210" r="144" stroke={`url(#${ringGradId})`} strokeWidth="18" />
            <circle cx="210" cy="210" r="134" stroke="var(--border-strong)" strokeOpacity="0.18" strokeWidth="1" />
          </svg>

          {/* Layer 3: Precision ticks & circadian hands (elevated plane) */}
          <svg
            viewBox="0 0 420 420"
            fill="none"
            className="absolute inset-0 size-full text-accent-primary/28"
            style={{ transform: "translateZ(24px)" }}
          >
            {Array.from({ length: 12 }).map((_, idx) => {
              const rad = ((idx * 30 - 90) * Math.PI) / 180;
              const x1 = 210 + Math.cos(rad) * 118;
              const y1 = 210 + Math.sin(rad) * 118;
              const x2 = 210 + Math.cos(rad) * 128;
              const y2 = 210 + Math.sin(rad) * 128;
              return (
                <line
                  key={idx}
                  x1={x1}
                  y1={y1}
                  x2={x2}
                  y2={y2}
                  stroke="currentColor"
                  strokeWidth={idx % 3 === 0 ? "2" : "1"}
                  strokeLinecap="round"
                />
              );
            })}
            <path d="M210 112 V210 L276 248" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
            <circle cx="210" cy="210" r="7" fill="var(--surface-card)" stroke="currentColor" strokeWidth="2" />
          </svg>

          {/* Layer 4: Floating 3D circadian orbital nodes */}
          {ORBITAL_NODES.map((node) => {
            const rad = (node.angle * Math.PI) / 180;
            const leftPct = 50 + Math.cos(rad) * (node.radius / 4.2);
            const topPct = 50 + Math.sin(rad) * (node.radius / 4.2);
            return (
              <span
                key={node.label}
                className="absolute flex size-8 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-surface-card bg-surface-card/90 text-[10px] font-bold shadow-[var(--shadow-card)]"
                style={{
                  left: `${leftPct}%`,
                  top: `${topPct}%`,
                  color: node.colorVar,
                  transform: `translateZ(${node.z}px)`,
                }}
              >
                {node.label}
              </span>
            );
          })}
        </motion.div>
      </div>

      {/* Zone 3: Right Torn-Paper Editorial Wing (CSS background-image lg+ only) */}
      <motion.div
        aria-hidden="true"
        style={{
          x: rightParallaxX,
          y: rightParallaxY,
          maskImage:
            "linear-gradient(to bottom, transparent 0%, rgba(0,0,0,1) 10%, rgba(0,0,0,1) 90%, transparent 100%)",
          WebkitMaskImage:
            "linear-gradient(to bottom, transparent 0%, rgba(0,0,0,1) 10%, rgba(0,0,0,1) 90%, transparent 100%)",
        }}
        className="pointer-events-none absolute -inset-y-6 right-0 z-0 hidden w-[24vw] max-w-[410px] select-none will-change-transform lg:block xl:w-[26vw]"
      >
        <div
          className={`${rightWingClass} size-full ${isStory ? "opacity-72" : "opacity-82"}`}
        />
        <svg
          viewBox="0 0 100 1000"
          preserveAspectRatio="none"
          className="kairos-paper-wing-shadow pointer-events-none absolute inset-y-0 -left-px h-full w-24"
        >
          <path d={rightTornEdge} fill="none" stroke="var(--surface-card)" strokeWidth="7" strokeLinejoin="round" />
          <path d={rightTornPath} fill="var(--surface-canvas)" />
          <path d={rightTornEdge} fill="none" stroke="var(--border-subtle)" strokeWidth="1.2" strokeLinejoin="round" opacity="0.85" />
        </svg>
      </motion.div>

      {/* Foreground Interactive Content */}
      <div className="relative z-10">{children}</div>
    </div>
  );
});

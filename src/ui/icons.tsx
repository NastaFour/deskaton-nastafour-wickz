/**
 * Bespoke geometric SVG icons and semantic token mappings for Kairos UI.
 * Encodes circadian blocks and intake conditions by both shape and OKLCH token
 * so schedules remain unmistakable in grayscale 1-meter print proofs.
 */
import type { DoseBlock, IntakeCondition } from "@/public";

export function KairosEmblem({ className = "size-8" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 40 40"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <rect x="2" y="2" width="36" height="36" rx="11" fill="currentColor" fillOpacity="0.11" />
      <path
        d="M29.4 10.6A13.5 13.5 0 1 0 33 23.8"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      <circle cx="31.8" cy="14" r="1.9" fill="currentColor" />
      <path d="M15 11.5V28.5" stroke="currentColor" strokeWidth="2.7" strokeLinecap="round" />
      <path
        d="M26 12.2L15.6 20L27.2 28.2"
        stroke="currentColor"
        strokeWidth="2.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="15.3" cy="20" r="2.2" fill="currentColor" />
    </svg>
  );
}

export function KairosWordmark({
  iconClassName = "size-8 text-accent-primary",
  textClassName = "kairos-display text-xl font-bold leading-none tracking-tight text-fg-primary",
}: {
  iconClassName?: string;
  textClassName?: string;
}) {
  return (
    <span className="inline-flex items-center gap-2.5">
      <KairosEmblem className={iconClassName} />
      <span className={textClassName}>
        Kairos<span className="text-accent-primary">By</span>
      </span>
    </span>
  );
}

export function BlockCircadianIcon({
  block,
  className = "size-6",
}: {
  block: DoseBlock;
  className?: string;
}) {
  switch (block) {
    case "manana":
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <path d="M3 17H21" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          <path d="M7 17A5 5 0 0 1 17 17" fill="currentColor" fillOpacity="0.22" stroke="currentColor" strokeWidth="2" />
          <path d="M12 5V8M5.6 9.6L7.7 11.7M18.4 9.6L16.3 11.7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
      );
    case "mediodia":
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <circle cx="12" cy="12" r="4.5" fill="currentColor" fillOpacity="0.25" stroke="currentColor" strokeWidth="2" />
          <path
            d="M12 2.5V5M12 19V21.5M2.5 12H5M19 12H21.5M5.3 5.3L7.1 7.1M16.9 16.9L18.7 18.7M18.7 5.3L16.9 7.1M7.1 16.9L5.3 18.7"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </svg>
      );
    case "tarde":
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <path d="M3 18H21" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          <path d="M7.5 14A4.5 4.5 0 0 1 16.5 14" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          <path d="M12 6V8.5M6 10.5L7.8 11.8M18 10.5L16.2 11.8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          <path d="M8 21H16" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
      );
    case "noche":
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <path
            d="M19.5 14.5A7.5 7.5 0 0 1 9.5 4.5A7.5 7.5 0 1 0 19.5 14.5Z"
            fill="currentColor"
            fillOpacity="0.24"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <circle cx="17.5" cy="6.5" r="1.2" fill="currentColor" />
        </svg>
      );
  }
}

export function IntakeBadgeIcon({
  condition,
  className = "size-4",
}: {
  condition: IntakeCondition;
  className?: string;
}) {
  switch (condition) {
    case "ayunas":
      return (
        <svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
          <circle cx="10" cy="10" r="7" stroke="currentColor" strokeWidth="1.8" />
          <path d="M10 6V10L12.8 11.8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      );
    case "con_alimentos":
      return (
        <svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
          <path d="M6.5 3.5V9M4.5 3.5V7.5C4.5 8.6 5.4 9.5 6.5 9.5C7.6 9.5 8.5 8.6 8.5 7.5V3.5M6.5 9.5V16.5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
          <path d="M13.5 3.5V16.5M13.5 3.5C15.2 4.3 15.8 6.5 15.5 10H13.5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case "antes_de_dormir":
      return (
        <svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
          <path d="M15.8 12.2A5.8 5.8 0 0 1 7.8 4.2A5.8 5.8 0 1 0 15.8 12.2Z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
        </svg>
      );
    case "indistinto":
      return (
        <svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
          <rect x="4" y="7" width="12" height="6" rx="3" stroke="currentColor" strokeWidth="1.7" />
          <path d="M10 7V13" stroke="currentColor" strokeWidth="1.7" />
        </svg>
      );
  }
}

export const BLOCK_STYLES: Record<
  DoseBlock,
  {
    headerBg: string;
    accentText: string;
    topRule: string;
    badgeBg: string;
    subtitle: string;
  }
> = {
  manana: {
    headerBg: "bg-block-manana-soft",
    accentText: "text-block-manana",
    topRule: "border-t-4 border-t-block-manana",
    badgeBg: "bg-block-manana-soft text-fg-primary border border-block-manana/30",
    subtitle: "Al despertar y desayuno",
  },
  mediodia: {
    headerBg: "bg-block-mediodia-soft",
    accentText: "text-block-mediodia",
    topRule: "border-t-[6px] border-t-block-mediodia",
    badgeBg: "bg-block-mediodia-soft text-fg-primary border border-block-mediodia/30",
    subtitle: "Horario de almuerzo",
  },
  tarde: {
    headerBg: "bg-block-tarde-soft",
    accentText: "text-block-tarde",
    topRule: "border-t-4 border-t-block-tarde",
    badgeBg: "bg-block-tarde-soft text-fg-primary border border-block-tarde/30",
    subtitle: "Media tarde",
  },
  noche: {
    headerBg: "bg-block-noche-soft",
    accentText: "text-block-noche",
    topRule: "border-t-4 border-t-block-noche",
    badgeBg: "bg-block-noche-soft text-fg-primary border border-block-noche/30",
    subtitle: "Cena y antes de dormir",
  },
};

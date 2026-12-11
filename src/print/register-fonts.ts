/**
 * Shared @react-pdf/renderer font registration for Kairos PDF deliverables.
 * Loads Atkinson Hyperlegible (KairosSans) once and disables automatic hyphenation.
 */
import { Font } from "@react-pdf/renderer";

let fontsInitialized = false;

export function ensureKairosPdfFonts(): void {
  if (fontsInitialized) return;
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  Font.register({
    family: "KairosSans",
    fonts: [
      { src: `${origin}/fonts/KairosSans-Regular.ttf`, fontWeight: 400 },
      { src: `${origin}/fonts/KairosSans-Bold.ttf`, fontWeight: 700 },
    ],
  });
  Font.registerHyphenationCallback((word) => [word]);
  fontsInitialized = true;
}

/**
 * Root layout for Kairos Next.js 15 App Router.
 * Loads Braille Institute Atkinson Hyperlegible locally via next/font/local
 * to guarantee 1:1 screen-to-paper legibility and zero external font latency.
 */
import type { Metadata } from "next";
import localFont from "next/font/local";
import type { ReactNode } from "react";
import "./globals.css";

const kairosSans = localFont({
  src: [
    {
      path: "../../public/fonts/KairosSans-Regular.ttf",
      weight: "400",
      style: "normal",
    },
    {
      path: "../../public/fonts/KairosSans-Bold.ttf",
      weight: "700",
      style: "normal",
    },
  ],
  variable: "--font-kairos-sans",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Kairos — Kit Operativo de Medicación para Familias",
  description:
    "Transforma fotografías de cajas y recetas en horarios claros para el refrigerador, alertas verificadas en openFDA, tarjeta de emergencia y calendario familiar.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="es" className={kairosSans.variable}>
      <body className="bg-surface-canvas text-fg-primary antialiased selection:bg-accent-soft selection:text-fg-primary">
        {children}
      </body>
    </html>
  );
}

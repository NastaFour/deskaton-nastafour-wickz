/**
 * Root layout for KairosBy Next.js 15 App Router.
 * Loads Fraunces (display serif), Plus Jakarta Sans (clean UI sans), and local Atkinson
 * Hyperlegible (clinical dosage legibility), wrapped with MotionProvider and AccountProvider.
 */
import type { Metadata } from "next";
import { Fraunces, Plus_Jakarta_Sans } from "next/font/google";
import localFont from "next/font/local";
import type { ReactNode } from "react";
import { PRODUCT_NAME } from "@/brand";
import type { AccountStateResponse } from "@/public";
import { getSessionUserIdFromCookies } from "@/server/auth";
import { fileCareStore } from "@/server/care-store";
import { AccountProvider } from "@/ui/AccountContext";
import { MotionProvider } from "@/ui/MotionProvider";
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

const fraunces = Fraunces({
  subsets: ["latin"],
  weight: ["600", "700"],
  variable: "--font-fraunces",
  display: "swap",
});

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-jakarta",
  display: "swap",
});

export const metadata: Metadata = {
  title: `${PRODUCT_NAME} — Horario, alertas y cuidado familiar`,
  description:
    "Transforma recetas y cajas en un horario diario exacto y seguro, con recordatorios proactivos, verificación openFDA y hoja imprimible para el refrigerador.",
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [{ url: "/icon.svg", type: "image/svg+xml" }],
    shortcut: "/icon.svg",
    apple: "/icon.svg",
  },
};

const EMPTY_INITIAL_ACCOUNT_STATE: AccountStateResponse = {
  authenticated: false,
  user: null,
  plans: [],
  activePlanId: null,
  doseLogs: {},
  contingencyLog: {},
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  let initialAccountState: AccountStateResponse = EMPTY_INITIAL_ACCOUNT_STATE;
  let ssrFailed = false;
  try {
    const userId = await getSessionUserIdFromCookies();
    if (userId) {
      const loaded = await fileCareStore.getAccountState(userId);
      if (loaded) initialAccountState = loaded;
    }
  } catch {
    ssrFailed = true;
    initialAccountState = EMPTY_INITIAL_ACCOUNT_STATE;
  }

  return (
    <html
      lang="es"
      className={`${kairosSans.variable} ${fraunces.variable} ${plusJakarta.variable}`}
    >
      <body className="bg-surface-canvas text-fg-primary antialiased selection:bg-accent-soft selection:text-fg-primary">
        <MotionProvider>
          <AccountProvider initialState={initialAccountState} ssrFailed={ssrFailed}>
            {children}
          </AccountProvider>
        </MotionProvider>
      </body>
    </html>
  );
}

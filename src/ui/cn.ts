/**
 * Tailwind CSS 4 class merging utility (clsx + tailwind-merge).
 * Used strictly for conditional variants and prop overrides across src/ui/*.
 */
import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

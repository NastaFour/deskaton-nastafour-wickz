/**
 * Browser Notification API adapter implementing NotificationChannelAdapter cleanly.
 * Provides safe capability checks, instant test notifications with in-app toast fallback,
 * and WhatsApp share URL builders without coupling domain logic to browser globals.
 */
import {
  formatDoseNotification,
  getNextDose,
  type NotificationChannelAdapter,
  type NotificationPermissionState,
  type ScheduledNotificationPayload,
} from "@/core";
import type { CarePlan } from "@/public";

export class WebNotificationAdapter implements NotificationChannelAdapter {
  readonly channel = "web" as const;

  constructor(private readonly onFallback?: (payload: ScheduledNotificationPayload) => void) {}

  isSupported(): boolean {
    return typeof window !== "undefined" && "Notification" in window;
  }

  getPermission(): NotificationPermissionState {
    if (!this.isSupported()) return "unsupported";
    return window.Notification.permission;
  }

  async requestPermission(): Promise<NotificationPermissionState> {
    if (!this.isSupported()) return "unsupported";
    try {
      return await window.Notification.requestPermission();
    } catch {
      return window.Notification.permission;
    }
  }

  async send(payload: ScheduledNotificationPayload): Promise<boolean> {
    if (this.isSupported() && window.Notification.permission === "granted") {
      try {
        new window.Notification(payload.title, {
          body: payload.body,
          tag: payload.key,
          icon: "/icon.svg",
        });
        return true;
      } catch {
        // Fallback to in-app visual banner when host OS suppresses native notifications.
      }
    }
    this.onFallback?.(payload);
    return false;
  }
}

export async function sendTestDoseNotification(
  plan: CarePlan,
  takenMap: Record<string, string>,
  leadMinutes: number,
  adapter: NotificationChannelAdapter,
): Promise<{ deliveredNative: boolean; payload: ScheduledNotificationPayload | null }> {
  const next = getNextDose(plan, takenMap, new Date());
  const dose = next.nextDose ?? plan.schedule[0];
  if (!dose) {
    return { deliveredNative: false, payload: null };
  }
  const now = new Date();
  const dateKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const payload = formatDoseNotification(
    plan,
    dose,
    leadMinutes > 0 ? "upcoming" : "due",
    leadMinutes,
    dateKey,
    now,
  );
  const deliveredNative = await adapter.send(payload);
  return { deliveredNative, payload };
}

export function createWhatsAppShareUrl(message: string): string {
  return `https://wa.me/?text=${encodeURIComponent(message)}`;
}

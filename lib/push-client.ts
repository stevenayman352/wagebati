"use client";

import {
  deletePushSubscriptionAction,
  getPushBootstrapAction,
  savePushSubscriptionAction
} from "@/app/actions/push";
import { isPushSubscriptionCurrent } from "@/lib/push-subscription";

export type PushSetupStatus =
  | "unsupported"
  | "need-install"
  | "denied"
  | "idle"
  | "subscribed"
  | "failed";

export function isIOSDevice() {
  if (typeof navigator === "undefined") return false;
  return /ipad|ipod|iphone/i.test(navigator.userAgent);
}

export function isStandaloneMode() {
  if (typeof window === "undefined") return false;
  if (window.matchMedia?.("(display-mode: standalone)").matches) return true;
  if ("standalone" in navigator && (navigator as unknown as { standalone?: boolean }).standalone) return true;
  return false;
}

export function pushSupported() {
  return (
    typeof window !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = atob(base64);
  const outputArray = new Uint8Array(new ArrayBuffer(rawData.length));
  for (let i = 0; i < rawData.length; ++i) outputArray[i] = rawData.charCodeAt(i);
  return outputArray;
}

async function subscribeWithRetry(
  registration: ServiceWorkerRegistration,
  applicationServerKey: ArrayBuffer
): Promise<PushSubscription> {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey
      });
    } catch (err) {
      const last = attempt === 2;
      if (last) throw err;
      await new Promise((resolve) => setTimeout(resolve, 300 * (attempt + 1)));
      const fresh = await navigator.serviceWorker.ready;
      if (fresh.installing || fresh.waiting) {
        await new Promise((resolve) => setTimeout(resolve, 500));
      }
    }
  }
  throw new Error("تعذر الاشتراك في الإشعارات.");
}

async function persist(subscription: PushSubscription, vapidKey: string) {
  const json = subscription.toJSON();
  const fd = new FormData();
  fd.set("endpoint", subscription.endpoint);
  fd.set("p256dh", json.keys?.p256dh ?? "");
  fd.set("auth", json.keys?.auth ?? "");
  fd.set("vapidKey", vapidKey);
  const result = await savePushSubscriptionAction(fd);
  if (!result.ok) throw new Error(result.message || "تعذر حفظ الاشتراك.");
}

export async function ensurePushSubscription(options?: { requestPermission?: boolean }): Promise<
  { status: "subscribed" } | { status: Exclude<PushSetupStatus, "subscribed">; message?: string }
> {
  if (!pushSupported()) {
    return { status: isIOSDevice() && !isStandaloneMode() ? "need-install" : "unsupported" };
  }
  if (isIOSDevice() && !isStandaloneMode()) {
    return { status: "need-install" };
  }

  let permission = Notification.permission;
  if (permission === "default" && options?.requestPermission) {
    permission = await Notification.requestPermission();
  }
  if (permission === "denied") return { status: "denied" };
  if (permission !== "granted") return { status: "idle" };

  try {
    await navigator.serviceWorker.register("/sw.js");
    const registration = await navigator.serviceWorker.ready;

    // One action returns both the VAPID key and every subscription already
    // stored for this user, so each dashboard mount no longer pays for two
    // server-action round trips.
    const bootstrap = await getPushBootstrapAction().catch(() => null);
    const currentKey = bootstrap?.ok ? bootstrap.vapidKey : null;
    if (!currentKey) throw new Error("تعذر إعداد مفتاح الإشعارات.");

    const existing = await registration.pushManager.getSubscription();
    if (existing && isPushSubscriptionCurrent(bootstrap, existing.endpoint)) {
      return { status: "subscribed" };
    }

    if (existing) await existing.unsubscribe().catch(() => {});

    const keyBytes = urlBase64ToUint8Array(currentKey);
    if (keyBytes.length !== 65 || keyBytes[0] !== 4) {
      throw new Error("مفتاح الإشعارات غير صالح.");
    }
    const subscription = await subscribeWithRetry(registration, keyBytes.slice().buffer);
    await persist(subscription, currentKey);
    return { status: "subscribed" };
  } catch (err) {
    return { status: "failed", message: err instanceof Error ? err.message : "تعذر تفعيل الإشعارات." };
  }
}

export async function removePushSubscription() {
  if (!pushSupported()) return;
  try {
    const registration = await navigator.serviceWorker.getRegistration("/sw.js");
    const fd = new FormData();
    if (registration) {
      const subscription = await registration.pushManager.getSubscription();
      if (subscription) {
        fd.set("endpoint", subscription.endpoint);
        await subscription.unsubscribe().catch(() => {});
      }
    }
    await deletePushSubscriptionAction(fd).catch(() => {});
  } catch {
    // ignore
  }
}

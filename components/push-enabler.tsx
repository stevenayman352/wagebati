"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { deletePushSubscriptionAction, getMyPushSubscriptionAction, getVapidPublicKeyAction, savePushSubscriptionAction } from "@/app/actions/push";

type Status = "checking" | "unsupported" | "idle" | "granting" | "done" | "denied" | "failed" | "need-install";

const LOCK = "≡ا¤¤";

function isIOS() {
  if (typeof navigator === "undefined") return false;
  return /ipad|ipod|iphone/i.test(navigator.userAgent);
}

function isStandalone() {
  if (typeof window === "undefined") return false;
  if (window.matchMedia?.("(display-mode: standalone)").matches) return true;
  if ("standalone" in navigator && (navigator as unknown as { standalone?: boolean }).standalone) return true;
  return false;
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = atob(base64);
  const outputArray = new Uint8Array(new ArrayBuffer(rawData.length));
  for (let i = 0; i < rawData.length; ++i) outputArray[i] = rawData.charCodeAt(i);
  return outputArray;
}

export function PushEnabler() {
  const [status, setStatus] = useState<Status>("checking");
  const [error, setError] = useState<string | null>(null);

  async function repairSubscription(registration: ServiceWorkerRegistration, knownPublicKey?: string) {
    const existing = await registration.pushManager.getSubscription();
    if (existing) await existing.unsubscribe().catch(() => {});
    const permission =
      Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
    if (permission !== "granted") throw new Error("ي┐╜?ي┐╜? ي┐╜?ي┐╜?ي┐╜? ي┐╜?ي┐╜?ي┐╜?ي┐╜ي┐╜ي┐╜?.");
    const publicKey = knownPublicKey || await getVapidPublicKeyAction();
    const keyBytes = urlBase64ToUint8Array(publicKey);
    if (keyBytes.length !== 65 || keyBytes[0] !== 4) {
      throw new Error("ي┐╜?ي┐╜?ي┐╜?ي┐╜?ي┐╜? ي┐╜?ي┐╜?ي┐╜?ي┐╜?ي┐╜? ي┐╜?ي┐╜?ي┐╜? ي┐╜ي┐╜ي┐╜?ي┐╜?ي┐╜?.");
    }
    const subscription = await subscribeWithRetry(registration, keyBytes.slice().buffer);
    await persist(subscription, publicKey);
  }

  async function enable() {
    setStatus("granting");
    setError(null);
    try {
      if (isIOS() && !isStandalone()) {
        setStatus("need-install");
        return;
      }
      await navigator.serviceWorker.register("/sw.js");
      const registration = await navigator.serviceWorker.ready;
      const currentKey = await getVapidPublicKeyAction();
      const existing = await registration.pushManager.getSubscription();
      const saved = await getMyPushSubscriptionAction();
      if (existing && saved.ok && saved.endpoint === existing.endpoint && saved.vapidKey === currentKey) {
        setStatus("done");
        return;
      }
      await repairSubscription(registration, currentKey);
      setStatus("done");
    } catch (err) {
      console.error(err);
      setStatus("failed");
      setError(err instanceof Error ? err.message : "╪ز╪╣╪░╪▒ ╪ز┘╪╣┘è┘ ╪د┘╪ح╪┤╪╣╪د╪▒╪د╪ز.");
    }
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
    throw new Error("╪ز╪╣╪░╪▒ ╪د┘╪د╪┤╪ز╪▒╪د┘â ┘┘è ╪«╪»┘à╪ر ╪د┘╪»┘╪╣.");
  }

  async function persist(subscription: PushSubscription, vapidKey: string) {
    const json = subscription.toJSON();
    const fd = new FormData();
    fd.set("endpoint", subscription.endpoint);
    fd.set("p256dh", json.keys?.p256dh ?? "");
    fd.set("auth", json.keys?.auth ?? "");
    fd.set("vapidKey", vapidKey);
    const result = await savePushSubscriptionAction(fd);
    if (!result.ok) throw new Error(result.message);
  }

  async function disable() {
    try {
      const registration = await navigator.serviceWorker.getRegistration("/sw.js");
      if (registration) {
        const subscription = await registration.pushManager.getSubscription();
        const fd = new FormData();
        if (subscription) {
          fd.set("endpoint", subscription.endpoint);
          await subscription.unsubscribe();
        }
        await deletePushSubscriptionAction(fd);
      }
    } catch (err) {
      console.error(err);
    }
    setStatus("idle");
  }

  useEffect(() => {
    let active = true;
    (async () => {
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
        if (active) setStatus(isIOS() && !isStandalone() ? "need-install" : "unsupported");
        return;
      }
      try {
        const registration = await navigator.serviceWorker.getRegistration("/sw.js");
        if (!registration) {
          if (active) setStatus("idle");
          return;
        }
        const existing = await registration.pushManager.getSubscription();
        if (!existing) {
          if (active) setStatus("idle");
          return;
        }
        const currentKey = await getVapidPublicKeyAction();
        const saved = await getMyPushSubscriptionAction();
        if (saved.ok && saved.endpoint === existing.endpoint && saved.vapidKey === currentKey) {
          if (active) setStatus("done");
          return;
        }
        if (Notification.permission === "granted") {
          await repairSubscription(registration, currentKey);
          if (active) setStatus("done");
        } else if (active) {
          setStatus("idle");
        }
      } catch {
        if (active) setStatus("idle");
      }
    })();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (status === "checking") return null;

  return (
    <section className="mb-4 flex flex-col items-start gap-2 rounded-lg border bg-card p-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-start gap-3">
        <span className="text-xl leading-none" aria-hidden>
          {LOCK}
        </span>
        <div>
          <p className="font-medium">╪د┘╪ح╪┤╪╣╪د╪▒╪د╪ز ╪د┘┘┘ê╪▒┘è╪ر</p>
          <p className="text-sm text-muted-foreground">
            {status === "done"
              ? "┘à┘╪╣┘╪ر ظ¤ ╪│╪ز╪╕┘ç╪▒ ╪د┘╪ز┘╪ذ┘è┘ç╪د╪ز ╪ص╪ز┘ë ╪╣┘╪» ╪ح╪║┘╪د┘é ╪د┘╪ز╪╖╪ذ┘è┘é."
              : status === "denied"
                ? "╪ز┘à ╪▒┘╪╢ ╪د┘╪ح╪░┘ ┘à┘ ╪د┘┘à╪ز╪╡┘╪ص. ┘╪╣┘ّ┘┘ç ┘à┘ ╪ح╪╣╪»╪د╪»╪د╪ز ╪د┘┘à┘ê┘é╪╣."
                : status === "need-install"
                  ? "┘╪╣┘ّ┘ ╪د┘╪ح╪┤╪╣╪د╪▒╪د╪ز ┘à┘ ╪ز╪╖╪ذ┘è┘é ┘ê╪د╪ش╪ذ╪د╪ز┘è ╪د┘┘à╪س╪ذ┘ّ╪ز ╪╣┘┘ë ╪د┘╪┤╪د╪┤╪ر ╪د┘╪▒╪خ┘è╪│┘è╪ر."
                  : status === "unsupported"
                    ? "┘╪د ┘è╪»╪╣┘à ┘à╪ز╪╡┘╪ص┘â ╪د┘╪ح╪┤╪╣╪د╪▒╪د╪ز ╪د┘┘┘ê╪▒┘è╪ر."
                    : status === "failed"
                      ? `╪ز╪╣╪░╪▒ ╪د┘╪ز┘╪╣┘è┘. ${error ?? ""}`
                      : "┘╪╣┘ّ┘ ╪د┘╪ح╪┤╪╣╪د╪▒╪د╪ز ┘╪ز╪╡┘┘â ╪د┘╪ز┘╪ذ┘è┘ç╪د╪ز ╪╣┘┘ë ┘ç╪░╪د ╪د┘╪ش┘ç╪د╪▓."}
          </p>
        </div>
      </div>
      {status === "done" ? (
        <Button type="button" variant="outline" size="sm" onClick={() => void disable()}>
          ╪ح┘è┘é╪د┘
        </Button>
      ) : status === "unsupported" || status === "denied" || status === "need-install" ? null : (
        <Button type="button" size="sm" onClick={() => void enable()} disabled={status === "granting"}>
          {status === "granting" ? "╪ش╪د╪▒┘ ╪د┘╪ز┘╪╣┘è┘..." : "╪ز┘╪╣┘è┘ ╪د┘╪ح╪┤╪╣╪د╪▒╪د╪ز"}
        </Button>
      )}
    </section>
  );
}

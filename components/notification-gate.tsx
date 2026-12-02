"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { Bell, BellOff, X } from "lucide-react";
import {
  ensurePushSubscription,
  isIOSDevice,
  isStandaloneMode,
  pushSupported
} from "@/lib/push-client";

type PermissionState = NotificationPermission | "checking" | "unsupported" | "need-install";

function getEnvironmentPermission(): PermissionState {
  if (!pushSupported()) {
    return isIOSDevice() && !isStandaloneMode() ? "need-install" : "unsupported";
  }
  return Notification.permission;
}

const subscribePermission = () => () => {};
const getServerPermission = (): PermissionState => "checking";

export function NotificationGate({ children }: { children: React.ReactNode }) {
  const [permissionOverride, setPermissionOverride] = useState<PermissionState | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const [working, setWorking] = useState(false);
  const environmentPermission = useSyncExternalStore(
    subscribePermission,
    getEnvironmentPermission,
    getServerPermission
  );
  const permission = permissionOverride ?? environmentPermission;

  useEffect(() => {
    if (environmentPermission === "granted") {
      void ensurePushSubscription({ requestPermission: false });
    }
  }, [environmentPermission]);

  async function enable() {
    if (permission === "unsupported") return;
    if (isIOSDevice() && !isStandaloneMode()) {
      setPermissionOverride("need-install");
      return;
    }
    setWorking(true);
    try {
      if ("Notification" in window && Notification.permission === "default") {
        await Notification.requestPermission();
      }
      const result = await ensurePushSubscription({ requestPermission: false });
      if (result.status === "subscribed") {
        setPermissionOverride("granted");
        setDismissed(true);
      } else if (result.status === "denied" || ("Notification" in window && Notification.permission === "denied")) {
        setPermissionOverride("denied");
      } else if (result.status === "need-install") {
        setPermissionOverride("need-install");
      } else if (result.status === "unsupported") {
        setPermissionOverride("unsupported");
      } else {
        setPermissionOverride("Notification" in window ? Notification.permission : "unsupported");
      }
    } finally {
      setWorking(false);
    }
  }

  const needsPrompt =
    !dismissed &&
    permission !== "checking" &&
    permission !== "granted" &&
    permission !== "unsupported";

  return (
    <>
      {needsPrompt ? (
        <div
          role="status"
          className="fixed inset-x-0 top-0 z-[100] flex items-center justify-center bg-card/95 px-4 py-2.5 shadow-md backdrop-blur-xl sm:px-6"
        >
          <div className="flex w-full max-w-5xl items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2.5 text-sm">
              {permission === "denied" ? (
                <BellOff className="size-4 shrink-0 text-warning" />
              ) : (
                <Bell className="size-4 shrink-0 text-primary" />
              )}
              <p className="min-w-0 text-muted-foreground">
                {permission === "denied"
                  ? "الإشعارات معطّلة. فعّلها من إعدادات المتصفح/التطبيق ثم أعد المحاولة."
                  : permission === "need-install"
                    ? "على iPhone: افتح الموقع في Safari ثم «مشاركة» > «إضافة إلى الشاشة الرئيسية» وافتح التطبيق المثبّت لتفعيل الإشعارات."
                    : "فعّل الإشعارات لتصلك تنبيهات الواجبات فوراً."}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <Button type="button" size="sm" onClick={() => void enable()} disabled={working}>
                {working ? "جارٍ..." : "تفعيل"}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-7 rounded-full"
                onClick={() => setDismissed(true)}
                aria-label="إغلاق"
              >
                <X className="size-4" />
              </Button>
            </div>
          </div>
        </div>
      ) : null}
      {children}
    </>
  );
}

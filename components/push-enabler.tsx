"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  ensurePushSubscription,
  isIOSDevice,
  isStandaloneMode,
  pushSupported,
  removePushSubscription,
  type PushSetupStatus
} from "@/lib/push-client";

type Status = "checking" | PushSetupStatus | "granting";

export function PushEnabler() {
  const [status, setStatus] = useState<Status>("checking");
  const [error, setError] = useState<string | null>(null);

  async function refresh(requestPermission = false) {
    const result = await ensurePushSubscription({ requestPermission });
    if (result.status === "failed") {
      setError(result.message ?? "تعذر تفعيل الإشعارات.");
      setStatus("failed");
      return;
    }
    setError(null);
    setStatus(result.status);
  }

  async function enable() {
    if (isIOSDevice() && !isStandaloneMode()) {
      setStatus("need-install");
      return;
    }
    setStatus("granting");
    await refresh(true);
  }

  async function disable() {
    await removePushSubscription();
    setStatus("idle");
  }

  useEffect(() => {
    let active = true;
    (async () => {
      if (!pushSupported()) {
        if (active) setStatus(isIOSDevice() && !isStandaloneMode() ? "need-install" : "unsupported");
        return;
      }
      if (Notification.permission === "granted") {
        const result = await ensurePushSubscription({ requestPermission: false });
        if (!active) return;
        if (result.status === "failed") {
          setError(result.message ?? "تعذر تفعيل الإشعارات.");
          setStatus("failed");
        } else {
          setStatus(result.status);
        }
        return;
      }
      if (active) {
        setStatus(
          Notification.permission === "denied"
            ? "denied"
            : isIOSDevice() && !isStandaloneMode()
              ? "need-install"
              : "idle"
        );
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  if (status === "checking") return null;

  return (
    <section className="mb-4 flex flex-col items-start gap-2 rounded-lg border bg-card p-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-start gap-3">
        <span className="text-xl leading-none" aria-hidden>
          🔔
        </span>
        <div>
          <p className="font-medium">إشعارات فورية</p>
          <p className="text-sm text-muted-foreground">
            {status === "subscribed"
              ? "مفعّل — ستصلك الإشعارات فور وصولها."
              : status === "denied"
                ? "تم رفض الإذن. فعّله من إعدادات المتصفح/التطبيق ثم أعد المحاولة."
                : status === "need-install"
                  ? "على iPhone: افتح الموقع في Safari ثم «مشاركة» > «إضافة إلى الشاشة الرئيسية» وافتح التطبيق المثبّت، وبعدها اضغط تفعيل."
                  : status === "unsupported"
                    ? "لا يدعم هذا المتصفح الإشعارات الفورية."
                    : status === "failed"
                      ? `تعذر التفعيل. ${error ?? ""}`
                      : "فعّل الإشعارات لتصلك تنبيهات الواجبات فوراً."}
          </p>
        </div>
      </div>
      {status === "subscribed" ? (
        <Button type="button" variant="outline" size="sm" onClick={() => void disable()}>
          إيقاف
        </Button>
      ) : status === "unsupported" ? null : (
        <Button type="button" size="sm" onClick={() => void enable()} disabled={status === "granting"}>
          {status === "granting" ? "جارٍ التفعيل..." : "تفعيل الإشعارات"}
        </Button>
      )}
    </section>
  );
}

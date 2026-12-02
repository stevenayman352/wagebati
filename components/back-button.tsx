"use client";

import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";

export function BackButton({
  fallbackHref = "/teacher",
  preferHistory = true
}: {
  fallbackHref?: string;
  preferHistory?: boolean;
}) {
  const router = useRouter();

  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      className="-mx-2 text-muted-foreground"
      onClick={() => {
        if (preferHistory && typeof window !== "undefined" && window.history.length > 1) {
          router.back();
        } else {
          router.replace(fallbackHref);
        }
      }}
    >
      رجوع
    </Button>
  );
}
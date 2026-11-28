"use client";

import Link from "next/link";
import { Button } from "@/components/ui/button";
import { BrandLogo } from "@/components/brand-logo";

export default function AdminErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-4 p-6 text-center" dir="rtl">
      <BrandLogo className="size-20 rounded-3xl" />
      <h1 className="text-2xl font-bold text-foreground">╪ص╪»╪س ╪«╪╖╪ث ┘┘è ┘┘ê╪ص╪ر ╪د┘╪ح╪»╪د╪▒╪ر</h1>
      <p className="max-w-md text-muted-foreground">╪ز╪╣╪░┘ّ╪▒ ╪ز╪ص┘à┘è┘ ┘ç╪░┘ç ╪د┘╪╡┘╪ص╪ر. ╪ص╪د┘ê┘ ┘à╪▒╪ر ╪ث╪«╪▒┘ë╪î ┘ê╪ح╪░╪د ╪د╪│╪ز┘à╪▒╪ز ╪د┘┘à╪┤┘â┘╪ر ╪د╪▒╪ش╪╣ ┘┘┘ê╪ص╪ر ╪د┘╪ح╪»╪د╪▒╪ر.</p>
      <div className="flex flex-wrap items-center justify-center gap-2">
        <Button type="button" onClick={reset}>╪ح╪╣╪د╪»╪ر ╪د┘┘à╪ص╪د┘ê┘╪ر</Button>
        <Button asChild variant="outline">
          <Link href="/admin">╪د┘╪╣┘ê╪»╪ر ┘┘┘ê╪ص╪ر ╪د┘╪ح╪»╪د╪▒╪ر</Link>
        </Button>
      </div>
    </main>
  );
}

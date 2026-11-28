"use client";

import Link from "next/link";
import { Button } from "@/components/ui/button";
import { BrandLogo } from "@/components/brand-logo";

export default function StudentErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-4 p-6 text-center" dir="rtl">
      <BrandLogo className="size-20 rounded-3xl" />
      <h1 className="text-2xl font-bold text-foreground">╪ص╪»╪س ╪«╪╖╪ث ┘┘è ╪╡┘╪ص╪ر ╪د┘╪╖╪د┘╪ذ</h1>
      <p className="max-w-md text-muted-foreground">╪ز╪╣╪░┘ّ╪▒ ╪ز╪ص┘à┘è┘ ┘ç╪░┘ç ╪د┘╪╡┘╪ص╪ر. ╪ص╪د┘ê┘ ┘à╪▒╪ر ╪ث╪«╪▒┘ë╪î ┘ê╪ح╪░╪د ╪د╪│╪ز┘à╪▒╪ز ╪د┘┘à╪┤┘â┘╪ر ╪د╪▒╪ش╪╣ ┘┘╪╡┘╪ص╪ر ╪د┘╪▒╪خ┘è╪│┘è╪ر.</p>
      <div className="flex flex-wrap items-center justify-center gap-2">
        <Button type="button" onClick={reset}>╪ح╪╣╪د╪»╪ر ╪د┘┘à╪ص╪د┘ê┘╪ر</Button>
        <Button asChild variant="outline">
          <Link href="/student">╪د┘╪╣┘ê╪»╪ر ┘┘╪╡┘╪ص╪ر ╪د┘╪▒╪خ┘è╪│┘è╪ر</Link>
        </Button>
      </div>
    </main>
  );
}

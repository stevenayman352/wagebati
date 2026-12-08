import type { ReactNode } from "react";
import { AdminSidebar } from "@/components/admin-sidebar";
import { AdminMobileMenu } from "@/components/admin-mobile-menu";
import { supportUnreadPeople, readerKeyForProfile } from "@/lib/support/reader";
import { getSessionAccessToken } from "@/lib/auth";
import type { Profile } from "@/lib/types";

/**
 * Shared admin shell: vertical sidebar (desktop) + sticky top bar with a
 * mobile "menu" hamburger linking to each section page.
 *
 * The support unread count is resolved here rather than threaded through every
 * page, so a new admin section gets the badge for free and cannot forget it.
 * Pass `supportUnread` explicitly only when the page already has the number —
 * the support inbox does, to avoid a redundant round trip.
 */
export async function AdminLayout({
  profile,
  title,
  subtitle,
  supportUnread,
  children
}: {
  profile: Profile;
  title: string;
  subtitle: string;
  supportUnread?: number;
  children: ReactNode;
}) {
  const accessToken = await getSessionAccessToken();
  const resolvedSupportUnread =
    supportUnread ??
    (accessToken ? await supportUnreadPeople(readerKeyForProfile(profile), accessToken) : 0);

  return (
    <div dir="rtl" className="min-h-dvh bg-[linear-gradient(180deg,oklch(0.975_0.01_250)_0%,oklch(0.985_0.004_240)_18rem,oklch(0.982_0.005_245)_100%)] md:flex">
      <AdminSidebar supportUnread={resolvedSupportUnread} />

      <div className="min-w-0 flex-1">
        <header className="sticky top-0 z-30 border-b border-border/60 bg-background/80 backdrop-blur-xl supports-[backdrop-filter]:bg-background/72">
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3 md:px-8 md:py-4">
            <div className="flex min-w-0 items-center gap-3">
              <AdminMobileMenu supportUnread={resolvedSupportUnread} />
              <div className="min-w-0">
                <p className="mb-0.5 hidden text-[0.7rem] font-semibold tracking-wide text-muted-foreground sm:block">لوحة الإدارة</p>
                <h1 className="truncate font-amiri text-[1.75rem] font-bold leading-tight tracking-tight md:text-3xl">{title}</h1>
                <p className="hidden truncate text-xs text-muted-foreground sm:block">{subtitle} · {profile.full_name}</p>
              </div>
            </div>
            <div className="hidden items-center rounded-full border border-border/70 bg-card/80 px-3 py-1.5 text-xs font-medium text-muted-foreground shadow-sm sm:flex">
              {profile.role === "admin" ? "حساب الإدارة" : "حساب"}
            </div>
          </div>
        </header>

        <main className="animate-page-in mx-auto w-full max-w-6xl overflow-x-hidden px-4 py-6 md:px-8 md:py-8">{children}</main>
      </div>
    </div>
  );
}

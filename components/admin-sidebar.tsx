"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTransition } from "react";
import { LogOut } from "lucide-react";
import { cn } from "@/lib/utils";
import { BrandLogo } from "@/components/brand-logo";
import { ADMIN_NAV, ADMIN_TEACHER_NAV, AdminNavBadge } from "@/components/admin-nav";
import { signOutAction } from "@/app/actions/auth";

export function AdminSidebar({ supportUnread = 0 }: { supportUnread?: number }) {
  const pathname = usePathname();
  const [pending, startTransition] = useTransition();

  const renderItem = (n: (typeof ADMIN_NAV)[number]) => {
    const Icon = n.icon;
    const active = n.exact ? pathname === n.href : pathname.startsWith(n.href);
    return (
      <Link
        key={n.href}
        href={n.href}
        aria-current={active ? "page" : undefined}
        className={cn(
          "group flex min-h-10 items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition-[color,background-color,box-shadow] duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30",
          active
            ? "bg-primary/10 text-primary shadow-[inset_0_0_0_1px_oklch(0.5_0.2_262/0.08)]"
            : "text-muted-foreground hover:bg-muted/80 hover:text-foreground"
        )}
      >
        <Icon className={cn("size-4 shrink-0 transition-colors", active ? "text-primary" : "text-muted-foreground group-hover:text-foreground")} />
        <span className="min-w-0 truncate">{n.label}</span>
        <AdminNavBadge href={n.href} supportUnread={supportUnread} />
      </Link>
    );
  };

  return (
    <aside className="hidden shrink-0 border-l border-border/70 bg-card/80 backdrop-blur-sm md:sticky md:top-0 md:flex md:h-dvh md:w-[17rem] md:flex-col md:p-4">
      <div className="mb-6 flex items-center gap-3 rounded-2xl border border-border/60 bg-background/70 px-3 py-3">
        <BrandLogo className="size-10 rounded-xl" />
        <div className="min-w-0">
          <div className="truncate text-sm font-extrabold leading-none">واجباتي</div>
          <div className="mt-1 text-xs text-muted-foreground">لوحة المشرف</div>
        </div>
      </div>
      <nav className="flex flex-1 flex-col gap-1 overflow-y-auto pe-1">
        <div className="px-3 pb-2 text-[0.68rem] font-semibold tracking-wide text-muted-foreground">الإدارة</div>
        {ADMIN_NAV.map(renderItem)}
        <div className="my-3 border-t border-border/60 pt-3">
          <div className="px-3 pb-2 text-[0.68rem] font-semibold tracking-wide text-muted-foreground">مساحة المدرس</div>
          <div className="flex flex-col gap-1">{ADMIN_TEACHER_NAV.map(renderItem)}</div>
        </div>
      </nav>
      <div className="mt-4 border-t border-border/60 pt-3">
        <form
          action={() => {
            startTransition(async () => {
              await signOutAction();
            });
          }}
        >
          <button
            type="submit"
            disabled={pending}
            className="flex min-h-10 w-full items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30 disabled:opacity-50"
          >
            <LogOut className="size-4" />
            {pending ? "جارٍ الخروج..." : "تسجيل الخروج"}
          </button>
        </form>
      </div>
    </aside>
  );
}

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
          "flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
          active ? "bg-primary/10 text-primary" : "text-muted-foreground hover:bg-primary/8 hover:text-foreground"
        )}
      >
        <Icon className="size-4" />
        {n.label}
        <AdminNavBadge href={n.href} supportUnread={supportUnread} />
      </Link>
    );
  };

  return (
    <aside className="hidden shrink-0 border-l border-border/70 bg-card md:sticky md:top-0 md:flex md:h-dvh md:w-64 md:flex-col md:p-5">
      <div className="mb-8 flex items-center gap-2.5">
        <BrandLogo className="size-10 rounded-xl" />
        <div>
          <div className="font-extrabold leading-none">واجباتي</div>
          <div className="mt-0.5 text-xs text-muted-foreground">لوحة المشرف</div>
        </div>
      </div>
      <nav className="flex flex-1 flex-col gap-1 overflow-y-auto">
        {ADMIN_NAV.map(renderItem)}
        <div className="my-2 border-t border-border/60 pt-2">
          <div className="px-3 pb-1 text-xs font-semibold text-muted-foreground">المدرس</div>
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
            className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive disabled:opacity-50"
          >
            <LogOut className="size-4" />
            {pending ? "جارٍ الخروج..." : "خروج"}
          </button>
        </form>
      </div>
    </aside>
  );
}

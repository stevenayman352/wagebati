"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { Button } from "@/components/ui/button";
import { Menu, X, LogOut } from "lucide-react";
import { signOutAction } from "@/app/actions/auth";
import { cn } from "@/lib/utils";
import { BrandLogo } from "@/components/brand-logo";
import { ADMIN_NAV, ADMIN_TEACHER_NAV, AdminNavBadge } from "@/components/admin-nav";

export function AdminMobileMenu({ supportUnread = 0 }: { supportUnread?: number }) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    if (!open) return;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = "";
    };
  }, [open]);

  const renderItem = (n: (typeof ADMIN_NAV)[number]) => {
    const Icon = n.icon;
    const active = n.exact ? pathname === n.href : pathname.startsWith(n.href);
    return (
      <Link
        key={n.href}
        href={n.href}
        onClick={() => setOpen(false)}
        aria-current={active ? "page" : undefined}
        className={cn(
          "flex min-h-11 items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30",
          active ? "bg-primary/10 text-primary" : "text-muted-foreground hover:bg-muted/80 hover:text-foreground"
        )}
      >
        <Icon className="size-4 shrink-0" />
        <span className="min-w-0 truncate">{n.label}</span>
        <AdminNavBadge href={n.href} supportUnread={supportUnread} />
      </Link>
    );
  };

  const drawer = open ? (
    <div className="fixed inset-0 z-[100]">
      <div
        className="absolute inset-0 bg-foreground/15 backdrop-blur-sm animate-in fade-in duration-200"
        onClick={() => setOpen(false)}
        aria-hidden
      />
      <aside
        className="absolute inset-y-0 right-0 z-10 flex w-[84%] max-w-xs flex-col border-l border-border/70 bg-card/98 shadow-raise animate-in slide-in-from-right duration-300 ease-out"
        role="dialog"
        aria-modal="true"
        aria-label="قائمة التنقل"
      >
        <div className="flex items-center justify-between border-b border-border/60 px-4 py-4">
          <div className="flex items-center gap-3">
            <BrandLogo className="size-10 rounded-xl" />
            <div>
              <div className="text-sm font-extrabold leading-none">واجباتي</div>
              <div className="mt-1 text-xs text-muted-foreground">لوحة المشرف</div>
            </div>
          </div>
          <Button type="button" variant="ghost" size="icon" aria-label="إغلاق القائمة" onClick={() => setOpen(false)}>
            <X className="size-5" />
          </Button>
        </div>
        <nav className="flex flex-1 flex-col gap-1 overflow-y-auto p-3">
          <div className="px-3 pb-2 text-[0.68rem] font-semibold tracking-wide text-muted-foreground">الإدارة</div>
          {ADMIN_NAV.map(renderItem)}
          <div className="my-3 border-t border-border/60 pt-3">
            <div className="px-3 pb-2 text-[0.68rem] font-semibold tracking-wide text-muted-foreground">مساحة المدرس</div>
            <div className="flex flex-col gap-1">{ADMIN_TEACHER_NAV.map(renderItem)}</div>
          </div>
        </nav>
        <div className="border-t border-border/60 p-3">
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
              className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30 disabled:opacity-50"
            >
              <LogOut className="size-4" />
              {pending ? "جارٍ الخروج..." : "تسجيل الخروج"}
            </button>
          </form>
        </div>
      </aside>
    </div>
  ) : null;

  return (
    <>
      <div className="relative">
        <Button type="button" variant="outline" size="icon" aria-label="فتح القائمة" className="md:hidden" onClick={() => setOpen(true)}>
          <Menu className="size-5" />
        </Button>
      </div>
      {typeof document !== "undefined" ? createPortal(drawer, document.body) : null}
    </>
  );
}

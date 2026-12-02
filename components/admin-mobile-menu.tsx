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
          "flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors",
          active ? "bg-primary/10 text-primary" : "text-muted-foreground hover:bg-primary/8 hover:text-foreground"
        )}
      >
        <Icon className="size-4" />
        {n.label}
        <AdminNavBadge href={n.href} supportUnread={supportUnread} />
      </Link>
    );
  };

  const drawer = open ? (
    <div className="fixed inset-0 z-[100]">
      <div
        className="absolute inset-0 bg-background/60 backdrop-blur-sm animate-in fade-in duration-200"
        onClick={() => setOpen(false)}
        aria-hidden
      />
      <aside
        className="absolute inset-y-0 right-0 z-10 flex w-[80%] max-w-xs flex-col border-l border-border/70 bg-card shadow-raise animate-in slide-in-from-right duration-300 ease-out"
        role="dialog"
        aria-modal="true"
        aria-label="قائمة التنقل"
      >
        <div className="flex items-center justify-between border-b border-border/60 px-4 py-3">
          <div className="flex items-center gap-2.5">
            <BrandLogo className="size-9 rounded-xl" />
            <div>
              <div className="text-sm font-extrabold leading-none">واجباتي</div>
              <div className="mt-0.5 text-xs text-muted-foreground">المشرف</div>
            </div>
          </div>
          <Button type="button" variant="ghost" size="icon" aria-label="إغلاق" onClick={() => setOpen(false)}>
            <X className="size-5" />
          </Button>
        </div>
        <nav className="flex flex-1 flex-col gap-1 overflow-y-auto p-3">
          {ADMIN_NAV.map(renderItem)}
          <div className="my-2 border-t border-border/60 pt-2">
            <div className="px-3 pb-1 text-xs font-semibold text-muted-foreground">المدرس</div>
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
              className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive disabled:opacity-50"
            >
              <LogOut className="size-4" />
              {pending ? "جارٍ الخروج..." : "خروج"}
            </button>
          </form>
        </div>
      </aside>
    </div>
  ) : null;

  return (
    <>
      <div className="relative">
        <Button type="button" variant="ghost" size="icon" aria-label="القائمة" onClick={() => setOpen(true)}>
          <Menu className="size-5" />
        </Button>
      </div>
      {typeof document !== "undefined" ? createPortal(drawer, document.body) : null}
    </>
  );
}

"use client";

import Link from "next/link";
import { Suspense } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { LayoutGrid, Bell, UserRound, Users, ClipboardList, BarChart3, LifeBuoy, Shield } from "lucide-react";
import { cn } from "@/lib/utils";

type NavItem = { href: string; label: string; icon: typeof LayoutGrid };

const TEACHER_ITEMS: NavItem[] = [
  { href: "/teacher", label: "الرئيسية", icon: LayoutGrid },
  { href: "/teacher/classes", label: "صفوفي", icon: Users },
  { href: "/teacher/assignments", label: "الواجبات", icon: ClipboardList },
  { href: "/teacher/statistics", label: "الإحصائيات", icon: BarChart3 },
  { href: "/notifications", label: "الإشعارات", icon: Bell },
  { href: "/teacher?tab=account", label: "الحساب", icon: UserRound }
];

const ROLE_ITEMS: Record<string, NavItem[]> = {
  student: [
    { href: "/student", label: "الرئيسية", icon: LayoutGrid },
    { href: "/student/support", label: "الدعم", icon: LifeBuoy },
    { href: "/student?tab=account", label: "الحساب", icon: UserRound }
  ],
  teacher: TEACHER_ITEMS,
  admin: [{ href: "/admin", label: "الإدارة", icon: Shield }, ...TEACHER_ITEMS]
};

function AppNavContent({ role, supportUnread = 0 }: { role: "student" | "teacher" | "admin"; supportUnread?: number }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const tab = searchParams.get("tab");
  const items = ROLE_ITEMS[role] ?? [];

  const isActive = (item: NavItem) => {
    if (item.href.includes("tab=account")) return tab === "account";
    if (item.href === "/admin") return pathname === "/admin" || pathname.startsWith("/admin/");
    if (item.href === "/student" || item.href === "/teacher")
      return pathname === item.href && tab !== "account";
    return pathname === item.href || pathname.startsWith(`${item.href}/`);
  };

  return (
    <nav
      aria-label="التنقل السفلي"
      className="fixed inset-x-0 bottom-0 z-40 px-3 pb-safe sm:px-4"
    >
      <div
        className={cn(
          "mx-auto flex w-full max-w-full items-stretch justify-around gap-1 overflow-hidden rounded-[28px] border border-border/70 bg-card/92 px-1.5 py-1.5 shadow-[0_10px_30px_-18px_oklch(0.25_0.03_258/0.45)] backdrop-blur-xl supports-[backdrop-filter]:bg-card/85 sm:px-2",
          role === "admin" ? "max-w-3xl" : "max-w-lg md:max-w-2xl"
        )}
      >
        {items.map((item) => {
          const active = isActive(item);
          const Icon = item.icon;
          return (
            <Link
              key={`${item.href}-${item.label}`}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className="group flex min-h-[3.5rem] min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-2xl px-1 py-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/35 md:min-h-16"
            >
              <span
                className={cn(
                  "relative flex h-9 w-12 items-center justify-center rounded-2xl transition-all duration-200 md:h-10 md:w-14",
                  active ? "bg-primary/12 shadow-[inset_0_0_0_1px_oklch(0.5_0.2_262/0.08)]" : "group-hover:bg-muted/80"
                )}
              >
                <Icon
                  className={cn(
                    "size-[1.15rem] transition-colors duration-200 md:size-[1.3rem]",
                    active ? "text-primary" : "text-muted-foreground group-hover:text-foreground"
                  )}
                />
                {item.href === "/student/support" && supportUnread > 0 ? (
                  <span
                    className="absolute -top-0.5 right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[0.58rem] font-bold leading-none text-primary-foreground ring-2 ring-card"
                    aria-label={`${supportUnread} رسائل غير مقروءة`}
                  >
                    {supportUnread > 99 ? "99+" : supportUnread}
                  </span>
                ) : null}
              </span>
              <span
                className={cn(
                  "w-full truncate px-0.5 text-center text-[0.62rem] font-semibold leading-none transition-colors duration-200 sm:text-[0.66rem] md:text-[0.72rem]",
                  active ? "text-primary" : "text-muted-foreground group-hover:text-foreground"
                )}
              >
                {item.label}
              </span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}

export function AppNav({ role, supportUnread = 0 }: { role: "student" | "teacher" | "admin"; supportUnread?: number }) {
  if (role !== "student" && role !== "teacher" && role !== "admin") return null;
  return (
    <Suspense fallback={null}>
      <AppNavContent role={role} supportUnread={supportUnread} />
    </Suspense>
  );
}
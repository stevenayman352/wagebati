import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Consistent page shell: centered max-width column (premium SaaS feel on
 * desktop, full-width comfortable on mobile) with top/bottom padding that
 * reserves space for the mobile bottom navigation.
 */
export function PageShell({
  children,
  className,
  wide,
  mainClassName
}: {
  children: ReactNode;
  className?: string;
  wide?: boolean;
  mainClassName?: string;
}) {
  return (
    <main
      dir="rtl"
      className={cn("animate-page-in mx-auto w-full max-w-6xl px-4 pb-[calc(var(--nav-h)+2rem)] pt-6 sm:px-5 md:px-8 md:pb-12 md:pt-10", mainClassName)}
    >
      <div className={cn(wide ? "" : "mx-auto max-w-3xl", className)}>{children}</div>
    </main>
  );
}

export function PageHeader({
  title,
  subtitle,
  children
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className="mb-7 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0 space-y-1">
        {typeof title === "string" ? <h1 className="text-[var(--text-h1)] font-extrabold tracking-tight">{title}</h1> : title}
        {subtitle ? <div className="text-sm leading-relaxed text-muted-foreground">{subtitle}</div> : null}
      </div>
      {children ? <div className="flex shrink-0 items-center gap-2">{children}</div> : null}
    </header>
  );
}

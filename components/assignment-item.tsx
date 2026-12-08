import Link from "next/link";
import { FileText, Link2 } from "lucide-react";
import type { StudentStatusKey } from "@/lib/assignment-status";
import { StatusPill } from "@/components/status-chip";
import { extractLinks, externalHref } from "@/lib/linkify";
import { cn } from "@/lib/utils";

type Row = {
  id: string;
  status: string;
  closed_at: string | null;
  grades?: { grade: number } | null;
  submissions?: { count: number }[] | null;
  assignment?: {
    title?: string;
    instructions?: string | null;
    due_at?: string | null;
    max_grade?: number;
    status?: string;
    classes?: { name?: string } | null;
  } | null;
};

export function AssignmentItem({
  href,
  row,
  accent,
  statusKey
}: {
  href: string;
  row: Row;
  accent: string;
  statusKey: StudentStatusKey;
}) {
  const resourceLinks = extractLinks(row.assignment?.instructions).slice(0, 2);
  return (
    <div className="animate-slide-up group relative overflow-hidden rounded-2xl border border-border/70 bg-card p-4 shadow-card transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/25 hover:shadow-raise active:translate-y-0 sm:p-4.5">
      <Link href={href} className="absolute inset-0 rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/35 focus-visible:ring-inset" aria-label={row.assignment?.title ?? "واجب"} />
      <div className="flex min-w-0 items-start gap-3.5">
        <div
          className={cn(
            "flex size-11 shrink-0 items-center justify-center rounded-2xl border transition-transform duration-200 group-hover:scale-[1.03] sm:size-12",
            accent
          )}
        >
          <FileText className="size-5" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-start justify-between gap-2">
            <div className="line-clamp-2 min-w-0 break-words text-base font-bold leading-snug">{row.assignment?.title ?? "واجب"}</div>
            <div className="shrink-0">
              <StatusPill statusKey={statusKey} />
            </div>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
            {row.assignment?.max_grade ? <span className="shrink-0">{row.assignment.max_grade} درجة</span> : null}
          </div>
          {row.assignment?.instructions ? (
            <p dir="auto" className="mt-2 whitespace-pre-line break-words text-xs leading-relaxed text-muted-foreground">
              {row.assignment.instructions}
            </p>
          ) : null}
          {resourceLinks.length ? (
            <div className="relative z-10 mt-2 flex flex-wrap gap-1.5">
              {resourceLinks.map((link) => (
                <a
                  key={link}
                  href={externalHref(link)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex max-w-full items-center gap-1 rounded-full border border-sky-200/80 bg-sky-50 px-2 py-0.5 text-[11px] font-medium text-sky-600 underline underline-offset-2"
                >
                  <Link2 className="size-3 shrink-0" />
                  <span dir="ltr" className="min-w-0 max-w-[11rem] truncate sm:max-w-[14rem]">{link}</span>
                </a>
              ))}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
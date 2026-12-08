"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { FileText, Pencil, Search } from "lucide-react";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { TEACHER_STATUSES, STATUS_LABEL, type TeacherStatusKey } from "@/lib/assignment-status";
import { formatAppDate } from "@/lib/dates";

export type ActiveHomeworkItem = {
  id: string;
  title: string;
  className: string | null;
  due_at: string | null;
  max_grade: number;
  total: number;
  statusCounts: Partial<Record<TeacherStatusKey, number>>;
};

const TABS: { key: TeacherStatusKey; label: string }[] = TEACHER_STATUSES.map((key) => ({
  key,
  label: STATUS_LABEL[key]
}));

// The dashboard's "not submitted" card folds overdue homework into it, so the
// list reached from that card has to count both or the numbers disagree.
function countFor(it: ActiveHomeworkItem, key: TeacherStatusKey) {
  if (key === "not_submitted") {
    return (it.statusCounts.not_submitted ?? 0) + (it.statusCounts.overdue_not_submitted ?? 0);
  }
  return it.statusCounts[key] ?? 0;
}

export function ActiveHomeworksView({
  items,
  initialTab
}: {
  items: ActiveHomeworkItem[];
  initialTab: TeacherStatusKey;
}) {
  const [tab, setTab] = useState<TeacherStatusKey>(initialTab);
  const [q, setQ] = useState("");
  const query = q.trim();

  const visible = useMemo(() => {
    let list = items.filter((it) => countFor(it, tab) > 0);
    if (query) {
      const needle = query;
      list = list.filter(
        (it) => it.title.includes(needle) || (it.className ?? "").includes(needle)
      );
    }
    return list;
  }, [items, tab, query]);

  const totalCounts = useMemo(() => {
    const counts = new Map<TeacherStatusKey, number>();
    for (const key of TEACHER_STATUSES) {
      counts.set(key, items.filter((it) => countFor(it, key) > 0).length);
    }
    return counts;
  }, [items]);

  const activeCount = (it: ActiveHomeworkItem) => countFor(it, tab);

  return (
    <div className="grid gap-4">
      <div className="relative">
        <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          dir="rtl"
          placeholder="ابحث عن واجب بالاسم أو الصف..."
          className="h-10 ps-9"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
      </div>

      <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 pb-1 md:mx-0 md:flex-wrap md:px-0">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key)}
            className={cn(
              "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-sm font-medium transition-colors",
              tab === t.key
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-card text-muted-foreground hover:border-primary/40 hover:text-foreground"
            )}
          >
            {t.label}
            <span className={cn("tabular-nums", tab === t.key ? "opacity-80" : "opacity-60")}>
              {totalCounts.get(t.key) ?? 0}
            </span>
          </button>
        ))}
      </div>

      {visible.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border bg-card/50 p-8 text-center text-sm text-muted-foreground">
          {query ? "لا توجد واجبات مطابقة للبحث." : "لا توجد واجبات بهذه الحالة."}
        </p>
      ) : (
        <div className="grid gap-2.5">
          {visible.map((a) => (
            <div key={a.id} className="group rounded-[var(--radius-lg)] border border-border/70 bg-card p-4 shadow-card transition-all hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-raise">
              <div className="flex items-start gap-3.5">
                <Link
                  href={`/teacher/assignments/${a.id}?status=${tab}`}
                  className="flex min-w-0 flex-1 items-start gap-3.5"
                >
                  <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                    <FileText className="size-5" />
                  </span>
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <span className="block line-clamp-2 break-words text-base font-bold">{a.title}</span>
                    <span className="block truncate text-xs text-muted-foreground">{a.className ? `فصل ${a.className}` : "بدون صف"}</span>
                    <span className="block text-xs text-muted-foreground">التسليم: {formatAppDate(a.due_at)}</span>
                    <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2.5 py-1 text-xs font-semibold text-primary">
                      {activeCount(a)} {STATUS_LABEL[tab]}
                    </span>
                  </div>
                </Link>
                <Link href={`/teacher/assignments/${a.id}/edit`} className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-border/70 px-2.5 py-1.5 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground">
                  <Pencil className="size-3.5" />
                  تعديل
                </Link>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
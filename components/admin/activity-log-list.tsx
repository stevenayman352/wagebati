"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { undoActivityAction } from "@/app/actions/admin";
import { actionLabel, canUndoLog, type ActivityLogRow } from "@/lib/activity-log";
import { formatAppDate } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { History, RotateCcw, Search, ShieldCheck, Undo2, UserRound } from "lucide-react";

const FILTERS: Array<{ key: string; label: string; prefix: string }> = [
  { key: "all", label: "الكل", prefix: "" },
  { key: "account", label: "الحسابات", prefix: "account." },
  { key: "class", label: "الصفوف", prefix: "class." },
  { key: "homework", label: "الواجبات", prefix: "homework." },
  { key: "grade", label: "الدرجات", prefix: "grade." },
  { key: "transfer", label: "النقل", prefix: "students." }
];

function roleLabel(role: string) {
  return role === "admin" ? "أدمن" : role === "teacher" ? "مُدرّس" : "طالب";
}

function actionTone(action: string) {
  if (action.includes("delete")) return "text-destructive";
  if (action.includes("create")) return "text-success";
  if (action.includes("update") || action.includes("save")) return "text-primary";
  return "text-foreground";
}

export function ActivityLogList({ logs }: { logs: ActivityLogRow[] }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const prefix = FILTERS.find((f) => f.key === filter)?.prefix ?? "";
    return logs.filter((log) => {
      if (prefix && !log.action.startsWith(prefix)) return false;
      if (!q) return true;
      return [log.actor_name, log.entity_label, log.description, actionLabel(log.action)]
        .join(" ")
        .toLowerCase()
        .includes(q);
    });
  }, [logs, query, filter]);

  const handleUndo = (id: string) => {
    if (pendingId) return;
    setError(null);
    setPendingId(id);
    startTransition(async () => {
      const fd = new FormData();
      fd.set("logId", id);
      const result = await undoActivityAction({ ok: false, message: "" }, fd);
      setPendingId(null);
      if (!result.ok) {
        setError(result.message);
        return;
      }
      router.refresh();
    });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="ابحث باسم المستخدم أو العملية..."
            className="pr-9"
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {FILTERS.map((f) => (
            <Button
              key={f.key}
              type="button"
              size="sm"
              variant={filter === f.key ? "default" : "outline"}
              onClick={() => setFilter(f.key)}
            >
              {f.label}
            </Button>
          ))}
        </div>
      </div>

      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      {filtered.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border bg-card/50 p-8 text-center text-sm text-muted-foreground">
          لا توجد عمليات مطابقة.
        </p>
      ) : null}

      <div className="grid gap-2.5">
        {filtered.map((log) => {
          const undoable = canUndoLog(log);
          return (
            <div key={log.id} className="rounded-xl border border-border/70 p-3.5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="flex min-w-0 items-start gap-2.5">
                  <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10">
                    {log.action === "activity.undo" ? (
                      <Undo2 className="size-4 text-primary" />
                    ) : log.entity_type === "account" ? (
                      <UserRound className="size-4 text-primary" />
                    ) : log.entity_type === "class" ? (
                      <History className="size-4 text-primary" />
                    ) : (
                      <ShieldCheck className="size-4 text-primary" />
                    )}
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={cn("text-sm font-semibold", actionTone(log.action))}>
                        {actionLabel(log.action)}
                      </span>
                      {log.entity_label ? <Badge variant="secondary">{log.entity_label}</Badge> : null}
                      {log.undone_at ? <Badge variant="outline">تم التراجع</Badge> : null}
                    </div>
                    {log.description ? (
                      <p className="mt-0.5 break-words text-xs text-muted-foreground">{log.description}</p>
                    ) : null}
                    <p className="mt-1 text-xs text-muted-foreground">
                      {log.actor_name} · {roleLabel(log.actor_role)} · {formatAppDate(log.created_at)}
                    </p>
                    {log.undone_at ? (
                      <p className="mt-1 text-xs text-muted-foreground">
                        تراجع {log.undoner?.full_name ?? ""} · {formatAppDate(log.undone_at)}
                      </p>
                    ) : null}
                  </div>
                </div>

                {log.undoable && !log.undone_at ? (
                  undoable ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="gap-1.5"
                      disabled={pendingId === log.id}
                      onClick={() => handleUndo(log.id)}
                    >
                      <RotateCcw className="size-3.5" />
                      {pendingId === log.id ? "جارٍ التراجع..." : "تراجع"}
                    </Button>
                  ) : (
                    <span className="text-xs text-muted-foreground">انتهت مهلة التراجع</span>
                  )
                ) : null}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

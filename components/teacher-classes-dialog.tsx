"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger
} from "@/components/ui/dialog";
import { setTeacherClassesAction } from "@/app/actions/admin";
import type { TransferClass } from "@/lib/transfer";
import type { ActionState } from "@/lib/types";
import { Loader2, School, Search } from "lucide-react";

const initialState: ActionState = { ok: false, message: "" };

/**
 * Admin-only dialog: attach/detach a teacher to any number of classes.
 * Saving replaces the teacher's class_teachers links with the selection.
 */
export function TeacherClassesDialog({
  teacherId,
  teacherName,
  classes,
  currentClassIds
}: {
  teacherId: string;
  teacherName: string;
  classes: TransferClass[];
  currentClassIds: string[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set(currentClassIds));
  const [query, setQuery] = useState("");
  const [state, setState] = useState<ActionState>(initialState);
  const [pending, setPending] = useState(false);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return classes;
    return classes.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.gradeLabel.toLowerCase().includes(q)
    );
  }, [classes, query]);

  const handleOpenChange = (value: boolean) => {
    setOpen(value);
    if (value) {
      setSelected(new Set(currentClassIds));
      setQuery("");
      setState(initialState);
      setPending(false);
    }
  };

  const toggle = (classId: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(classId)) next.delete(classId);
      else next.add(classId);
      return next;
    });
    if (state.message) setState(initialState);
  };

  const handleSave = async () => {
    if (pending) return;
    setPending(true);
    setState(initialState);
    const formData = new FormData();
    formData.append("userId", teacherId);
    selected.forEach((classId) => formData.append("classIds", classId));
    const result = await setTeacherClassesAction(initialState, formData);
    setPending(false);
    if (result.ok) {
      handleOpenChange(false);
      router.refresh();
    } else {
      setState(result);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button type="button" variant="ghost" size="sm" className="gap-1.5">
          <School className="size-3.5" /> الصفوف
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <School className="size-5" />
            صفوف المُدرّس
          </DialogTitle>
          <DialogDescription>
            اختر الصفوف التي تريد ربط المُدرّس «{teacherName}» بها. إلغاء التحديد يفك الربط بالصف.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-3 py-2">
          {classes.length > 6 ? (
            <div className="relative">
              <Search className="pointer-events-none absolute end-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="ابحث عن صف..."
                className="h-9 w-full rounded-lg border border-border bg-background px-3 pr-9 text-sm"
              />
            </div>
          ) : null}

          {classes.length === 0 ? (
            <p className="text-sm text-muted-foreground">لا توجد صفوف بعد.</p>
          ) : filtered.length === 0 ? (
            <p className="text-sm text-muted-foreground">لا توجد نتائج مطابقة لبحثك.</p>
          ) : (
            <div className="grid max-h-72 gap-1.5 overflow-y-auto pe-1">
              {filtered.map((c) => {
                const checked = selected.has(c.id);
                return (
                  <label
                    key={c.id}
                    className={`flex cursor-pointer items-center gap-2.5 rounded-lg border p-2.5 text-sm transition-colors ${
                      checked ? "border-primary/50 bg-primary/5" : "border-border/70 hover:bg-accent/40"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggle(c.id)}
                      disabled={pending}
                      className="size-4 shrink-0 accent-primary"
                    />
                    <span className="min-w-0 flex-1 truncate font-medium">{c.name}</span>
                    {c.gradeLabel ? (
                      <Badge variant="secondary">{c.gradeLabel}</Badge>
                    ) : (
                      <Badge variant="outline">بدون سنة</Badge>
                    )}
                  </label>
                );
              })}
            </div>
          )}

          <p className="text-xs text-muted-foreground">
            المحدد: {selected.size} من {classes.length}
          </p>

          {state.message ? (
            <p className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
              {state.message}
            </p>
          ) : null}
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={pending}>
            إلغاء
          </Button>
          <Button type="button" onClick={handleSave} disabled={pending}>
            {pending ? (
              <>
                <Loader2 className="size-4 animate-spin" /> جارِ الحفظ...
              </>
            ) : (
              "حفظ التغييرات"
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

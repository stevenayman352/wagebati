"use client";

import { useMemo, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CodeCheckInput } from "@/components/code-check-input";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from "@/components/ui/dialog";
import {
  commitImportAccountsAction,
  previewImportAccountsAction
} from "@/app/actions/admin";
import type { ImportPreviewResult, ImportPreviewRow } from "@/lib/import-accounts";
import type { ActionState } from "@/lib/types";
import { AlertCircle, CheckCircle2, Download, FileUp, Loader2 } from "lucide-react";

const initialState: ActionState = { ok: false, message: "" };

const COLUMN_LABELS: Record<string, string> = {
  code: "code",
  name: "name",
  role: "role",
  class: "class",
  password: "password",
  file: "ملف"
};

const ROLE_LABELS: Record<string, string> = {
  admin: "ادمن",
  teacher: "مُدرّس",
  student: "طالب"
};

type EditableRow = {
  row: number;
  code: string;
  name: string;
  role: string;
  className: string;
  password: string;
};

export function ImportAccountsForm() {
  const fileRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<ImportPreviewResult | null>(null);
  const [editedCodes, setEditedCodes] = useState<Record<number, string>>({});
  const [previewPending, setPreviewPending] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [report, setReport] = useState<ActionState | null>(null);
  const [reportDismissed, setReportDismissed] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);

  const reportOpen = Boolean(report?.message) && !reportDismissed;

  const pickFile = () => fileRef.current?.click();

  const handleFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const input = event.target;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;

    setReport(null);
    setReportDismissed(false);
    setPreviewError(null);
    setPreviewPending(true);

    const formData = new FormData();
    formData.append("file", file);
    const result = await previewImportAccountsAction(initialState, formData);
    setPreviewPending(false);

    if (result.ok && result.importPreview) {
      setPreview(result.importPreview);
      setEditedCodes({});
    } else {
      setReport(result);
    }
  };

  const codeFor = (row: ImportPreviewRow) => editedCodes[row.row] ?? row.code;

  const isCodeEdited = (row: ImportPreviewRow) => {
    const edited = editedCodes[row.row];
    return edited !== undefined && edited.trim().toLowerCase() !== row.code;
  };

  // Once a code is edited the original "code" issues may no longer apply; the
  // inline CodeCheckInput reports the new status instead.
  const visibleIssues = (row: ImportPreviewRow) =>
    isCodeEdited(row) ? row.issues.filter((issue) => issue.column !== "code") : row.issues;

  const readyCount = useMemo(
    () => (preview ? preview.rows.filter((row) => row.issues.length === 0).length : 0),
    [preview]
  );

  const buildRows = (cleanOnly: boolean): EditableRow[] => {
    if (!preview) return [];
    return preview.rows
      .filter((row) => !cleanOnly || row.issues.length === 0)
      .map((row) => ({
        row: row.row,
        code: codeFor(row),
        name: row.name,
        role: row.role,
        className: row.className,
        password: row.password
      }));
  };

  const closePreview = () => {
    setPreview(null);
    setEditedCodes({});
    setPreviewError(null);
  };

  const commit = async (cleanOnly: boolean) => {
    if (!preview || committing) return;
    const rows = buildRows(cleanOnly);
    if (rows.length === 0) {
      setPreviewError("لا توجد صفوف قابلة للاستيراد.");
      return;
    }

    setPreviewError(null);
    setCommitting(true);
    const formData = new FormData();
    formData.append("rowsJson", JSON.stringify(rows));
    const result = await commitImportAccountsAction(initialState, formData);
    setCommitting(false);

    if (result.ok) {
      setPreview(null);
      setEditedCodes({});
    }
    setReport(result);
    setReportDismissed(false);
  };

  const created = report?.created ?? 0;
  const rejected = report?.rejected ?? 0;
  const approved = Boolean(report?.ok) && created > 0;
  const hasProblems = preview ? preview.ready < preview.total : false;

  return (
    <>
      <form className="space-y-3">
        <input
          ref={fileRef}
          type="file"
          accept=".xlsx,.xls"
          className="hidden"
          onChange={handleFileChange}
        />

        <div className="flex flex-wrap gap-2">
          <Button type="button" onClick={pickFile} disabled={previewPending} className="flex-1">
            {previewPending ? <Loader2 className="size-4 animate-spin" /> : <FileUp className="size-4" />}
            {previewPending ? "جار فحص الملف..." : "استيراد الحسابات"}
          </Button>
          <Button asChild variant="outline">
            <a href="/api/import-template" download>
              <Download className="size-4" /> تحميل القالب
            </a>
          </Button>
        </div>
      </form>

      <Dialog open={preview !== null} onOpenChange={(value) => { if (!value) closePreview(); }}>
        <DialogContent showCloseButton={false} className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="text-lg">مراجعة الاستيراد</DialogTitle>
            <DialogDescription>
              راجع الصفوف قبل الإنشاء. إذا كان الكود مستخدمًا يظهر اسم صاحبه، ويمكنك تعديل الكود أو تخطي الصف.
            </DialogDescription>
          </DialogHeader>

          {preview ? (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="secondary">إجمالي {preview.total}</Badge>
                <Badge variant="default" className="bg-success/10 text-success">
                  جاهز {preview.ready}
                </Badge>
                {preview.conflicts > 0 ? (
                  <Badge variant="destructive">تعارض أكواد {preview.conflicts}</Badge>
                ) : null}
              </div>

              <div className="max-h-80 space-y-2 overflow-y-auto pe-1">
                {preview.rows.map((row) => {
                  const issues = visibleIssues(row);
                  return (
                    <div key={row.row} className="rounded-xl border border-border/70 p-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex min-w-0 flex-wrap items-center gap-2 text-sm">
                          <span className="font-mono text-xs text-muted-foreground">صف {row.row}</span>
                          <span className="font-semibold">{row.name || "بدون اسم"}</span>
                          <Badge variant="outline">
                            {ROLE_LABELS[row.resolvedRole ?? row.role] ?? (row.role || "بدون دور")}
                          </Badge>
                          {row.className ? (
                            <span className="text-xs text-muted-foreground">{row.className}</span>
                          ) : null}
                        </div>
                        {issues.length === 0 ? (
                          <CheckCircle2 className="size-4 shrink-0 text-success" />
                        ) : (
                          <AlertCircle className="size-4 shrink-0 text-destructive" />
                        )}
                      </div>

                      <div className="mt-2">
                        <CodeCheckInput
                          id={`import-code-${row.row}`}
                          value={codeFor(row)}
                          onChange={(value) =>
                            setEditedCodes((prev) => ({ ...prev, [row.row]: value }))
                          }
                          disabled={committing}
                        />
                      </div>

                      {issues.length > 0 ? (
                        <ul className="mt-1.5 space-y-1">
                          {issues.map((issue, index) => (
                            <li key={index} className="text-xs text-destructive">
                              {COLUMN_LABELS[issue.column] ?? issue.column}: {issue.message}
                            </li>
                          ))}
                        </ul>
                      ) : null}
                    </div>
                  );
                })}
              </div>

              {previewError ? (
                <p className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">{previewError}</p>
              ) : null}

              <DialogFooter className="flex-wrap gap-2">
                <Button type="button" variant="outline" onClick={closePreview} disabled={committing}>
                  إلغاء
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => commit(true)}
                  disabled={committing || readyCount === 0}
                >
                  {committing ? <Loader2 className="size-4 animate-spin" /> : `تخطي المشاكل واستيراد ${readyCount}`}
                </Button>
                <Button
                  type="button"
                  onClick={() => commit(false)}
                  disabled={committing || preview.total === 0}
                >
                  {committing ? (
                    <>
                      <Loader2 className="size-4 animate-spin" /> جار الاستيراد...
                    </>
                  ) : hasProblems ? (
                    "استيراد الكل بعد التعديل"
                  ) : (
                    `استيراد ${preview.total}`
                  )}
                </Button>
              </DialogFooter>
            </>
          ) : null}
        </DialogContent>
      </Dialog>

      <Dialog open={reportOpen} onOpenChange={(value) => { if (!value) setReportDismissed(true); }}>
        <DialogContent showCloseButton={false} className="sm:max-w-md">
          <DialogHeader className="flex items-center gap-2">
            <span
              className={`flex size-11 items-center justify-center rounded-full ${
                approved
                  ? "bg-success/10 text-success"
                  : rejected > 0
                    ? "bg-warning/10 text-warning"
                    : "bg-destructive/10 text-destructive"
              }`}
            >
              {approved ? <CheckCircle2 className="size-6" /> : <AlertCircle className="size-6" />}
            </span>
            <DialogTitle className="text-lg">{approved ? "تقرير الاستيراد" : "تعذر الاستيراد"}</DialogTitle>
            <DialogDescription className="text-center">{report?.message}</DialogDescription>
          </DialogHeader>

          {created > 0 || rejected > 0 ? (
            <div className="flex items-center justify-center gap-3">
              {created > 0 ? (
                <span className="flex items-center gap-1.5 rounded-full bg-success/10 px-3 py-1 text-sm font-bold text-success">
                  <CheckCircle2 className="size-4" /> تم إنشاء {created} حساب
                </span>
              ) : null}
              {rejected > 0 ? (
                <span className="flex items-center gap-1.5 rounded-full bg-destructive/10 px-3 py-1 text-sm font-bold text-destructive">
                  <AlertCircle className="size-4" /> مرفوض {rejected}
                </span>
              ) : null}
            </div>
          ) : null}

          {(report?.issues?.length ?? 0) > 0 ? (
            <div className="max-h-52 space-y-1.5 overflow-y-auto rounded-xl border border-border/70 bg-secondary/40 p-3">
              <p className="text-xs font-bold text-muted-foreground">تفاصيل المشاكل:</p>
              {report!.issues!.map((issue, index) => (
                <p key={index} className="text-xs leading-relaxed text-muted-foreground">
                  الصف {issue.row}
                  {issue.name ? ` · الاسم: ${issue.name}` : ""}
                  {issue.code ? ` · الكود: ${issue.code}` : ""}
                  {" · "}عمود {COLUMN_LABELS[issue.column] ?? issue.column}: {issue.message}
                </p>
              ))}
            </div>
          ) : null}

          <DialogFooter>
            <DialogClose asChild>
              <Button className="w-full sm:w-auto">إغلاق</Button>
            </DialogClose>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

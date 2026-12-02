import { notFound } from "next/navigation";
import { cacheLife, cacheTag } from "next/cache";
import { ActionForm } from "@/components/action-form";
import { DueDateInputs } from "@/components/due-date-inputs";
import { InstructionsWithLinks } from "@/components/instructions-with-links";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PageShell } from "@/components/page-shell";
import { AppNav } from "@/components/app-nav";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AttachmentUploader } from "../attachment-uploader";
import {
  deleteAssignmentAction,
  publishAssignmentAction,
  removeAttachmentAction,
  updateAssignmentAction
} from "@/app/actions/teacher";
import { requireSession } from "@/lib/auth";
import { createSupabaseTokenClient } from "@/lib/supabase/server";
import { FileText, Paperclip, Rocket, Trash2, Info } from "lucide-react";
import { BackButton } from "@/components/back-button";
import { formatAppDate } from "@/lib/dates";

type Attachment = {
  id: string;
  file_name: string;
  mime_type: string;
  file_size: number;
  created_at: string;
};

type AssignmentEditorData = {
  id: string;
  class_id: string;
  title: string;
  instructions: string | null;
  due_at: string | null;
  max_grade: number;
  status: string;
  published_at: string | null;
  classes: { name: string } | null;
};

async function loadAssignmentEditor(
  profileId: string,
  assignmentId: string,
  sessionToken: string,
  isAdmin: boolean
) {
  "use cache";
  cacheTag(`assignments:${profileId}`);
  cacheLife({ stale: 300, revalidate: 60, expire: 3600 });

  const supabase = createSupabaseTokenClient(sessionToken);

  let query = supabase
    .from("assignments")
    .select("id, class_id, title, instructions, due_at, max_grade, status, published_at, classes!inner(name)")
    .eq("id", assignmentId);
  if (!isAdmin) query = query.eq("teacher_id", profileId);
  const { data: assignmentRow } = await query.single();

  const assignment = assignmentRow as unknown as AssignmentEditorData | null;
  if (!assignment) return null;

  const { data: attachments } = await supabase
    .from("assignment_attachments")
    .select("id, file_name, mime_type, file_size, created_at, storage_path")
    .eq("assignment_id", assignmentId)
    .order("created_at");

  const rows = (attachments ?? []) as (Attachment & { storage_path: string })[];
  const signed: Record<string, string | null> = {};
  if (rows.length) {
    // One batched signing call instead of one request per attachment.
    const { data: signedUrls } = await supabase.storage
      .from("assignment-attachments")
      .createSignedUrls(
        rows.map((a) => a.storage_path),
        600
      );
    const urlByPath = new Map((signedUrls ?? []).map((u) => [u.path, u.signedUrl ?? null]));
    for (const a of rows) signed[a.id] = urlByPath.get(a.storage_path) ?? null;
  }

  return { assignment, attachments: rows, signed };
}

export default async function EditAssignmentPage({ params }: { params: Promise<{ id: string }> }) {
  const { profile, accessToken } = await requireSession(["teacher", "admin"]);
  const { id } = await params;

  const loaded = await loadAssignmentEditor(profile.id, id, accessToken, profile.role === "admin");
  if (!loaded) notFound();

  const assignment = loaded.assignment;
  const rows = loaded.attachments;
  const signed = loaded.signed;

  const published = assignment.status === "published";

  return (
    <>
      <PageShell>
        <div className="mb-5 flex items-center justify-between gap-3">
          <BackButton fallbackHref={`/teacher/assignments/${id}`} />
        </div>

        <header className="mb-6 flex items-center gap-3">
          <span className="flex size-12 items-center justify-center rounded-2xl bg-primary/12">
            <FileText className="size-6 text-primary" />
          </span>
          <div>
            <h1 className="text-[var(--text-h1)] font-extrabold">{assignment.title}</h1>
            <p className="mt-0.5 text-sm text-muted-foreground">{assignment.classes?.name}</p>
          </div>
          <div className="ms-auto">
            {published ? <Badge variant="success">منشور</Badge> : <Badge variant="secondary">مسودة</Badge>}
          </div>
        </header>

        <section className="mb-6 rounded-[var(--radius-lg)] border border-border/70 bg-card p-5 shadow-card">
          <h2 className="mb-1 text-[var(--text-h3)] font-bold">{published ? "تعديل الواجب النشط" : "تعديل المسودة"}</h2>
          <p className="mb-4 text-sm text-muted-foreground">
            {published
              ? "يمكنك تعديل الاسم والتفاصيل وموعد التسليم. الدرجة العظمى والصف معروضان فقط ولا يمكن تعديلهما بعد النشر."
              : "التعديلات متاحة قبل النشر فقط، وبعد النشر تُفتح المحادثات للطلاب."}
          </p>
          <ActionForm action={updateAssignmentAction} className="grid gap-4 md:grid-cols-2" submitLabel="حفظ التعديلات">
            <input type="hidden" name="assignmentId" value={id} />
            <div className="grid gap-1.5">
              <Label htmlFor="title">عنوان الواجب</Label>
              <Input id="title" name="title" defaultValue={assignment.title ?? ""} required />
            </div>
            <InstructionsWithLinks defaultValue={assignment.instructions ?? ""} />
            <DueDateInputs initialDueAt={assignment.due_at} />
            <div className="grid gap-1.5">
              <Label htmlFor="maxGrade">الدرجة العظمى</Label>
              <Input id="maxGrade" name="maxGrade" type="number" min="0.5" max="1000" step="0.5" defaultValue={assignment.max_grade ?? 10} required={!published} readOnly={published} disabled={published} />
              {published ? <input type="hidden" name="maxGrade" value={assignment.max_grade ?? 10} /> : null}
              {published ? <p className="text-xs text-muted-foreground">لا يمكن تعديل الدرجة العظمى بعد النشر.</p> : null}
            </div>
            <div className="grid gap-1.5 md:col-span-2">
              <Label>الصف</Label>
              <Input value={assignment.classes?.name ?? ""} readOnly disabled />
              {published ? <p className="text-xs text-muted-foreground">تغيير الصف بعد النشر غير مدعوم حاليًا لأنه مرتبط بمحادثات الطلاب ودرجاتهم.</p> : null}
            </div>
          </ActionForm>
        </section>

        <section className="mb-6 rounded-[var(--radius-lg)] border border-border/70 bg-card p-5 shadow-card">
          <h2 className="mb-1 flex items-center gap-2 text-[var(--text-h3)] font-bold">
            <Paperclip className="size-4 text-primary" />
            مرفقات الصور
          </h2>
          <p className="mb-4 text-sm text-muted-foreground">أضف صورًا توضيحية (JPG/PNG/WebP حتى 10MB لكل صورة).</p>
          {rows.length ? (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
              {rows.map((a) => (
                <figure key={a.id} className="grid gap-1.5">
                  {signed[a.id] ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={signed[a.id]!} alt={a.file_name} className="aspect-square w-full rounded-lg border border-border/70 object-cover" />
                  ) : (
                    <div className="aspect-square w-full rounded-lg border border-border/70 bg-muted" />
                  )}
                  <figcaption className="truncate text-xs text-muted-foreground">{a.file_name}</figcaption>
                  <form action={removeAttachmentAction}>
                    <input type="hidden" name="attachmentId" value={a.id} />
                    <Button type="submit" variant="outline" size="sm" className="w-full">
                      <Trash2 className="size-3.5" />
                      حذف
                    </Button>
                  </form>
                </figure>
              ))}
            </div>
          ) : null}
          {published ? <p className="text-sm text-muted-foreground">لا يمكن تعديل المرفقات بعد النشر.</p> : <AttachmentUploader assignmentId={id} />}
        </section>

        {!published ? (
          <div className="flex flex-wrap gap-2">
            <form action={publishAssignmentAction}>
              <input type="hidden" name="assignmentId" value={id} />
              <Button type="submit" className="gap-1.5">
                <Rocket className="size-4" />
                نشر للصف
              </Button>
            </form>
            <form action={deleteAssignmentAction}>
              <input type="hidden" name="assignmentId" value={id} />
              <Button type="submit" variant="destructive">
                <Trash2 className="size-4" />
                حذف المسودة
              </Button>
            </form>
          </div>
        ) : null}
      </PageShell>
      <AppNav role={profile.role} />
    </>
  );
}

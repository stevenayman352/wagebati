import { notFound } from "next/navigation";
import { AppNav } from "@/components/app-nav";
import { BackButton } from "@/components/back-button";
import { LiveConversationPanel } from "@/components/live-conversation-panel";
import { SubmissionHistory } from "@/components/submission-history";
import { LiveGradeRefresh } from "@/components/live-grade-refresh";
import type { ThreadMessage } from "@/components/conversation-thread";
import { requireRole } from "@/lib/auth";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { formatDueDate } from "@/components/due-date-card";
import { computeAssignmentStatus, type StudentStatusKey } from "@/lib/assignment-status";
import { isAssignmentVisibleToStudent } from "@/lib/student-visibility";
import { StatusPill } from "@/components/status-chip";
import { Paperclip, CalendarDays, Link2 } from "lucide-react";
import { extractLinks, externalHref } from "@/lib/linkify";
import { LinkifiedText } from "@/components/linkified-text";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogTrigger
} from "@/components/ui/dialog";

type SubmissionImage = {
  id: string;
  storage_path: string;
  file_name: string;
  mime_type: string;
  sort_number: number;
};

type Submission = {
  id: string;
  attempt_number: number;
  video_path: string | null;
  video_name: string | null;
  voice_path: string | null;
  voice_name: string | null;
  submitted_at: string;
  submission_images?: SubmissionImage[];
};

export default async function StudentAssignmentPage({ params }: { params: Promise<{ id: string }> }) {
  const profile = await requireRole(["student"]);
  const { id } = await params;
  const supabase = await createSupabaseServerClient();

  const [conversationRes, submissionsRes, messagesRes, mediaRes, membershipsRes] = await Promise.all([
    supabase
      .from("conversations")
      .select(
        "id, assignment_id, status, closed_by, closed_at, grades(grade), assignment:assignments!inner(title, instructions, due_at, max_grade, status, class_id, published_at, created_at)"
      )
      .eq("id", id)
      .eq("student_id", profile.id)
      .single(),
    supabase
      .from("submissions")
      .select("id, attempt_number, video_path, video_name, voice_path, voice_name, submitted_at, submission_images(id, storage_path, file_name, mime_type, sort_number)")
      .eq("conversation_id", id)
      .order("attempt_number", { ascending: false }),
    supabase
      .from("messages")
      .select("id, sender_id, sender_role, kind, body, storage_path, file_name, mime_type, file_size, original_file_size, compression_status, duration_seconds, deleted_from_storage_at, reply_to_message_id, created_at")
      .eq("conversation_id", id)
      .order("created_at")
      .limit(1000),
    // The loaded thread is capped at 1000 rows; a student's only video may be
    // older than that, so ask the database whether any video/voice exists.
    supabase
      .from("messages")
      .select("id")
      .eq("conversation_id", id)
      .eq("sender_role", "student")
      .in("kind", ["video", "voice"])
      .not("storage_path", "is", null)
      .is("deleted_at", null)
      .is("deleted_from_storage_at", null)
      .limit(1)
      .maybeSingle(),
    // The student's current class memberships: `created_at` is when they joined
    // a class, which decides whether homework published earlier is theirs.
    supabase.from("class_students").select("class_id, created_at").eq("student_id", profile.id)
  ]);
  const conversation = conversationRes.data;
  if (!conversation) notFound();

  const conv = conversation as unknown as {
    id: string;
    assignment_id: string;
    status: string;
    closed_by: string | null;
    closed_at: string | null;
    grades?: { grade: number } | null;
    assignment?: {
      title: string;
      instructions: string | null;
      due_at: string | null;
      max_grade: number;
      status: string;
      class_id: string;
      published_at: string | null;
      created_at: string;
    } | null;
  };

  const assignmentId = conv.assignment_id;
  const attachmentsRes = assignmentId
    ? await supabase
        .from("assignment_attachments")
        .select("id, file_name, mime_type, storage_path")
        .eq("assignment_id", assignmentId)
        .order("created_at")
    : { data: [] };

  const attachments = (attachmentsRes.data ?? []) as { id: string; file_name: string; storage_path: string }[];
  const submissions = (submissionsRes.data ?? []) as unknown as Submission[];
  const threadMessages = (messagesRes.data ?? []) as unknown as ThreadMessage[];

  const mediaTargets: { key: string; path: string }[] = submissions.flatMap((s) => [
    ...(s.video_path ? [{ key: `video-${s.id}`, path: s.video_path }] : []),
    ...(s.voice_path ? [{ key: `voice-${s.id}`, path: s.voice_path }] : []),
    ...(s.submission_images ?? []).map((img) => ({ key: `img-${img.id}`, path: img.storage_path }))
  ]);

  // The thread hides media whose object has already been purged, so signing
  // those paths is pure waste. Only live message media needs a URL.
  const messageMedia = threadMessages.filter(
    (m): m is typeof m & { storage_path: string } =>
      Boolean(m.storage_path) && !m.deleted_from_storage_at && !m.deleted_at
  );

  const [attachmentUrls, submissionUrlResults, messageUrlResults] = await Promise.all([
    attachments.length
      ? supabase.storage.from("assignment-attachments").createSignedUrls(attachments.map((a) => a.storage_path), 600)
      : Promise.resolve({ data: [] }),
    mediaTargets.length
      ? supabase.storage.from("submissions").createSignedUrls(mediaTargets.map((t) => t.path), 600)
      : Promise.resolve({ data: [] }),
    messageMedia.length
      ? supabase.storage
          .from("message-media")
          .createSignedUrls(messageMedia.map((m) => m.storage_path), 600)
      : Promise.resolve({ data: [] })
  ]);

  const attachmentUrlByPath = new Map((attachmentUrls.data ?? []).map((u) => [u.path, u.signedUrl ?? null]));
  const attachmentUrlList = attachments.map((a) => attachmentUrlByPath.get(a.storage_path) ?? null);

  const submissionUrlByPath = new Map((submissionUrlResults.data ?? []).map((u) => [u.path, u.signedUrl ?? null]));
  const submissionUrls: Record<string, string | null> = {};
  for (const t of mediaTargets) submissionUrls[t.key] = submissionUrlByPath.get(t.path) ?? null;

  const grade = conv.grades?.grade ?? null;

  // Same rule as the student dashboard: homework that had already ended before
  // the student joined the class is the teacher's history, not their homework.
  // Without this a direct link (notification, old message) still opened it.
  const joinedByClass: Record<string, string> = {};
  for (const e of (membershipsRes.data ?? []) as { class_id: string; created_at: string }[]) {
    joinedByClass[e.class_id] = e.created_at;
  }
  const hasStudentMedia = Boolean(mediaRes.data);
  const visible = isAssignmentVisibleToStudent({
    assignmentStatus: conv.assignment?.status ?? "",
    dueAt: conv.assignment?.due_at ?? null,
    publishedAt: conv.assignment?.published_at ?? null,
    createdAt: conv.assignment?.created_at ?? "",
    joinedAt: joinedByClass[conv.assignment?.class_id ?? ""] ?? null,
    hasActivity: grade !== null || submissions.length > 0 || hasStudentMedia
  });
  if (!visible) notFound();

  // Server component evaluated once per request; the timestamp is fresh each render.
  // eslint-disable-next-line react-hooks/purity
  const nowMs = Date.now();

  const statusKey = computeAssignmentStatus({
    role: "student",
    status: conv.status,
    closedBy: conv.closed_by,
    hasGrade: grade !== null,
    hasSubmission: submissions.length > 0,
    hasStudentMedia,
    dueAt: conv.assignment?.due_at ?? null,
    nowMs
  }) as StudentStatusKey;

  const messageUrlByPath = new Map((messageUrlResults.data ?? []).map((u) => [u.path, u.signedUrl ?? null]));
  const messageSigned: Record<string, string | null> = {};
  for (const m of threadMessages) {
    if (m.storage_path) messageSigned[m.id] = messageUrlByPath.get(m.storage_path) ?? null;
  }
  const resourceLinks = extractLinks(conv.assignment?.instructions);
  const returnTo = `/student/assignments/${id}`;

  return (
    <>
      <LiveGradeRefresh conversationId={id} />
      {/* Chat-first full-height layout */}
      <div className="relative flex h-dvh flex-col overflow-hidden">
        <header className="z-30 flex flex-col gap-3 border-b border-border/60 bg-card px-4 pt-3.5 pb-3 shadow-sm md:px-6">
          <div className="mx-auto flex w-full max-w-5xl items-center gap-3">
            <BackButton fallbackHref="/student" />
            <div className="min-w-0 flex-1">
              <h1 className="line-clamp-2 break-words text-xl font-extrabold leading-snug md:text-2xl">{conv.assignment?.title}</h1>
            </div>
          </div>

          <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center gap-2">
            <StatusPill statusKey={statusKey} />
            <span className="inline-flex items-center gap-1.5 rounded-full border border-border/70 bg-muted/40 px-3 py-1 text-xs font-bold text-muted-foreground">
              <CalendarDays className="size-3.5" />
              {formatDueDate(conv.assignment?.due_at ?? null)}
            </span>
            {submissions.length ? <SubmissionHistory submissions={submissions} urls={submissionUrls} /> : null}
          </div>

          {conv.assignment?.instructions ? (
            <div className="mx-auto flex w-full max-w-5xl items-center gap-2">
              <Dialog>
                <DialogTrigger asChild>
                  <button
                    type="button"
                    className="inline-flex list-none cursor-pointer items-center gap-1 rounded-full border border-border/70 bg-muted/40 px-3 py-1 text-xs font-bold text-muted-foreground transition-colors hover:bg-muted/70 hover:text-foreground"
                  >
                    <Paperclip className="size-3.5" />
                    التعليمات
                  </button>
                </DialogTrigger>
                <DialogContent
                  dir="rtl"
                  className="inset-x-4 left-4 right-4 max-h-[85dvh] w-auto max-w-[calc(100vw-2rem)] translate-x-0 overflow-x-hidden overflow-y-auto overscroll-contain break-words p-5 sm:left-1/2 sm:right-auto sm:w-full sm:max-w-2xl sm:-translate-x-1/2"
                >
                  <DialogTitle className="pe-8 text-right text-base font-bold">التعليمات</DialogTitle>
                  <p dir="auto" className="whitespace-pre-wrap break-words [overflow-wrap:anywhere] text-[0.95rem] leading-relaxed text-foreground/90">
                    <LinkifiedText text={conv.assignment.instructions ?? ""} returnTo={returnTo} />
                  </p>
                  {resourceLinks.length ? (
                    <div className="mt-4">
                      <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">الروابط ({resourceLinks.length})</p>
                      <div className="grid gap-2">
                        {resourceLinks.map((href) => (
                          <a
                            key={href}
                            href={externalHref(href)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="flex items-center gap-2 rounded-lg border border-sky-200/70 bg-sky-50 px-3 py-2 text-sm font-medium text-sky-600 underline underline-offset-2"
                          >
                            <Link2 className="size-4 shrink-0" />
                            <span dir="ltr" className="min-w-0 break-all [overflow-wrap:anywhere]">{href}</span>
                          </a>
                        ))}
                      </div>
                    </div>
                  ) : null}
                  {attachments.length ? (
                    <div className="mt-4">
                      <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">المرفقات ({attachments.length})</p>
                      <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-4 md:grid-cols-6">
                        {attachments.map((a, i) =>
                          attachmentUrlList[i] ? (
                            <a
                              key={a.id}
                              href={attachmentUrlList[i] ?? "#"}
                              target="_blank"
                              rel="noreferrer"
                              className="block"
                            >
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={attachmentUrlList[i] ?? ""}
                                alt={a.file_name}
                                className="aspect-square w-full rounded-lg border border-border/70 object-cover transition-transform hover:scale-[1.03]"
                              />
                            </a>
                          ) : (
                            <a
                              key={a.id}
                              href={attachmentUrlList[i] ?? "#"}
                              target="_blank"
                              rel="noreferrer"
                              className="flex aspect-square w-full items-center justify-center rounded-lg border border-dashed border-border p-1 text-center text-xs text-muted-foreground break-words"
                            >
                              {a.file_name}
                            </a>
                          )
                        )}
                      </div>
                    </div>
                  ) : null}
                </DialogContent>
              </Dialog>
            </div>
          ) : null}
        </header>

        {/* Conversation — fills remaining viewport height; the chat scrolls, header stays */}
        <main className="min-h-0 flex-1 px-2 pt-2 pb-20 sm:px-4 md:px-6 md:pb-24">
          <div className="mx-auto flex h-full w-full max-w-5xl flex-col rounded-[var(--radius-lg)] border border-border/70 bg-card shadow-card">
            <LiveConversationPanel
              conversationId={id}
              dueAt={conv.assignment?.due_at ?? null}
              initialStatus={conv.status}
              initial={threadMessages}
              signed={messageSigned}
              mineId={profile.id}
              fill
            />
          </div>
        </main>
      </div>

      <AppNav role="student" />
    </>
  );
}

import Link from "next/link";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { requireSession } from "@/lib/auth";
import { createSupabaseTokenClient } from "@/lib/supabase/server";
import { PageShell } from "@/components/page-shell";
import { AppNav } from "@/components/app-nav";
import { Button } from "@/components/ui/button";
import { BackButton } from "@/components/back-button";
import { FileText, Link2, Pencil } from "lucide-react";
import { cardStatusOf, homeworkStudentStatuses } from "@/lib/homework-students";
import { extractLinks, externalHref } from "@/lib/linkify";
import { isTeacherStatusKey } from "@/lib/assignment-status";
import { manualUnreadConversationIds } from "@/lib/conversation-unread";
import {
  AssignmentStudentsView,
  type AssignmentStudentRow
} from "@/components/assignment-students-view";
import { ConfirmCloseAssignment } from "@/components/confirm-close-assignment";
import { ReopenAssignmentDialog } from "@/components/reopen-assignment-dialog";
import { loadTeacherAssignmentRoster } from "@/lib/teacher-assignment-roster";

export default async function TeacherAssignmentPage({
  params,
  searchParams
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ status?: string }>;
}) {
  const { profile, accessToken } = await requireSession(["teacher", "admin"]);
  const { id } = await params;
  const { status } = await searchParams;

  const isAdmin = profile.role === "admin";

  // The teacher-class authorization read depends only on the signed-in teacher,
  // not on the assignment row, so it runs alongside the (cached) assignment
  // load instead of after it — removing a round trip from the critical path.
  // It lists the teacher's own class memberships (the exact query the teacher
  // dashboard and assignments list already use) and the membership test against
  // the loaded assignment's class id below is equivalent to filtering
  // `class_teachers` by that class id.
  const taughtClassIdsPromise = isAdmin
    ? null
    : (async () => {
        const supabase = createSupabaseTokenClient(accessToken);
        const { data } = await supabase
          .from("class_teachers")
          .select("class_id")
          .eq("teacher_id", profile.id);
        return (data ?? []).map((row) => row.class_id as string);
      })();

  const loaded = await loadTeacherAssignmentRoster(profile.id, id, accessToken);
  if (!loaded) {
    // Consume the in-flight authorization read so a rejection can't surface as
    // an unhandled error on the not-found path.
    await taughtClassIdsPromise?.catch(() => []);
    notFound();
  }
  const { assignment, rows, enrollments, submittedConversationIds, mediaActivityIds } = loaded;

  if (!isAdmin) {
    const classId = assignment.classes?.id;
    const taughtClassIds = (await taughtClassIdsPromise) ?? [];
    if (!classId || !taughtClassIds.includes(classId)) notFound();
  }

  const hasSubmission = new Set(submittedConversationIds);
  const mediaActive = new Set(mediaActivityIds);

  // eslint-disable-next-line react-hooks/purity
  const nowMs = Date.now();
  const maxGrade = assignment.max_grade ?? 20;

  // Student-based list: enrollment is the denominator, conversations carry
  // the status. Students who never opened the homework get a row linking to
  // their profile page instead of a conversation.
  const enrolled = new Set(enrollments.map((e) => e.student_id));
  const profileByStudent = new Map<string, { full_name: string; code: number }>();
  for (const e of enrollments) {
    if (e.student) profileByStudent.set(e.student_id, e.student);
  }
  for (const r of rows) {
    if (r.student && !profileByStudent.has(r.student_id)) {
      profileByStudent.set(r.student_id, r.student);
    }
  }

  const entries = homeworkStudentStatuses({
    enrolled,
    conversations: rows.map((r) => ({
      id: r.id,
      student_id: r.student_id,
      status: r.status,
      closed_by: r.closed_by,
      hasGrade: r.grades?.grade !== undefined && r.grades?.grade !== null,
      hasSubmission: hasSubmission.has(r.id) || (r.submissions?.[0]?.count ?? 0) > 0,
      hasStudentMedia: mediaActive.has(r.id)
    })),
    dueAt: assignment.due_at,
    nowMs
  });

  const rowById = new Map(rows.map((r) => [r.id, r]));
  const students: AssignmentStudentRow[] = [...entries.values()].map((entry) => {
    const row = entry.conversationId ? rowById.get(entry.conversationId) : undefined;
    const profile = profileByStudent.get(entry.studentId);
    return {
      key: entry.conversationId ?? `student:${entry.studentId}`,
      href: entry.conversationId
        ? `/teacher/conversations/${entry.conversationId}`
        : `/teacher/classes/${assignment.classes?.id}/students/${entry.studentId}`,
      conversationId: entry.conversationId ?? null,
      name: row?.student?.full_name ?? profile?.full_name ?? "طالب",
      code: row?.student?.code ?? profile?.code ?? "",
      grade: row?.grades?.grade ?? null,
      statusKey: entry.statusKey
    };
  });
  const initialStatus = status && isTeacherStatusKey(status) ? cardStatusOf(status) : "all";
  const unreadIds = await manualUnreadConversationIds(
    createSupabaseTokenClient(accessToken),
    profile.id,
    students.flatMap((student) => (student.conversationId ? [student.conversationId] : []))
  );

  // Confirm-close / reopen decisions stay conversation-based: they are about
  // closing or reopening the existing chat sessions, not the student list.
  const activeCount = rows.filter((r) => r.status === "active").length;
  const conversationEntries = [...entries.values()].filter((e) => e.conversationId !== null);
  const conversationCompletedCount = conversationEntries.filter(
    (e) => e.statusKey === "completed"
  ).length;

  return (
    <>
      <PageShell>
        <div className="mb-5 flex items-center justify-between gap-3">
          <BackButton fallbackHref="/teacher/assignments" />
          <div className="flex flex-wrap items-center gap-2">
            {assignment.status === "published" ? (
              <Button asChild variant="outline" size="sm">
                <Link href={`/teacher/assignments/${assignment.id}/edit`}>
                  <Pencil className="size-4" />
                  تعديل الواجب
                </Link>
              </Button>
            ) : null}
            {assignment.status === "published" ? (
              activeCount > 0 ? (
                <ConfirmCloseAssignment assignmentId={assignment.id} />
              ) : (
                <ReopenAssignmentDialog
                  assignmentId={assignment.id}
                  disabled={
                    conversationEntries.length > 0 &&
                    conversationCompletedCount === conversationEntries.length
                  }
                />
              )
            ) : null}
          </div>
        </div>

        <header className="mb-6 flex items-center gap-3">
          <span className="flex size-12 items-center justify-center rounded-2xl bg-primary/12">
            <FileText className="size-6 text-primary" />
          </span>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-[var(--text-h1)] font-extrabold">{assignment.title}</h1>
            <p dir="rtl" className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-sm text-muted-foreground">
              {assignment.classes?.name ? (
                <>
                  <span className="min-w-0 truncate">
                    فصل {assignment.classes.name}
                  </span>
                  <span aria-hidden="true">·</span>
                </>
              ) : null}
              <span className="whitespace-nowrap">
                {maxGrade} درجة
              </span>
            </p>
            {extractLinks(assignment.instructions).length ? (
              <div className="mt-2 flex flex-wrap gap-2">
                {extractLinks(assignment.instructions).map((href) => (
                  <a
                    key={href}
                    href={externalHref(href)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex max-w-full items-center gap-1 rounded-full border border-sky-200/80 bg-sky-50 px-2.5 py-1 text-xs font-medium text-sky-600 underline underline-offset-2"
                  >
                    <Link2 className="size-3.5 shrink-0" />
                    <span dir="ltr" className="max-w-[18rem] truncate">{href}</span>
                  </a>
                ))}
              </div>
            ) : null}
          </div>
        </header>

        <Suspense fallback={null}>
          <AssignmentStudentsView
            students={students}
            maxGrade={maxGrade}
            initialStatus={initialStatus}
            initialUnreadIds={[...unreadIds]}
          />
        </Suspense>
      </PageShell>
      <AppNav role={profile.role} />
    </>
  );
}
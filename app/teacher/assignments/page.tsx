import Link from "next/link";
import { cacheLife, cacheTag } from "next/cache";
import { requireSession } from "@/lib/auth";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseTokenClient } from "@/lib/supabase/server";
import { PageShell } from "@/components/page-shell";
import { AppNav } from "@/components/app-nav";
import { Badge } from "@/components/ui/badge";
import { BackButton } from "@/components/back-button";
import { ClipboardList, FileText, ChevronUp } from "lucide-react";
import { fetchStudentMediaSubmissions } from "@/lib/assignment-activity";
import {
  homeworkStudentStatuses,
  statusTotals,
  studentHasActivity
} from "@/lib/homework-students";
import { isTeacherStatusKey, type TeacherStatusKey } from "@/lib/assignment-status";
import { fetchAll, fetchAllInChunks } from "@/lib/supabase/fetch-all";
import { formatAppDate } from "@/lib/dates";
import { ActiveHomeworksView, type ActiveHomeworkItem } from "@/components/active-homeworks-view";

type AssignmentRow = {
  id: string;
  title: string;
  due_at: string | null;
  max_grade: number;
  status: string;
  class_id: string;
  classes?: { name: string } | null;
};

type ConversationRow = {
  id: string;
  assignment_id: string;
  student_id: string;
  status: string;
  closed_by: string | null;
};

async function loadTeacherAssignments(
  profileId: string,
  sessionToken: string,
  activeOnly: boolean,
  nowMs: number
) {
  "use cache: private";
  cacheTag(`assignments:${profileId}`);
  cacheLife({ stale: 60 });

  const userClient = createSupabaseTokenClient(sessionToken);
  // Which assignments the caller may see is decided by RLS on the assignment
  // read itself, so the separate class-membership lookup is gone. The reads
  // keyed by those assignment/class ids go through the service-role client:
  // the ids already prove ownership, and the per-row policy check is what made
  // a 1,600-row conversation read cost seconds.
  const admin = createSupabaseAdminClient();

  let query = userClient
    .from("assignments")
    .select("id, title, due_at, max_grade, status, class_id, created_at, classes!inner(name)")
    .order("created_at", { ascending: true });
  // The status-card view can only ever show published homework that has not
  // expired. Restricting the read here keeps drafts and the historical archive
  // out of the conversations/submissions/grades queries below — those archive
  // reads were what made tapping a dashboard card take seconds.
  if (activeOnly) query = query.eq("status", "published");

  const { data: raw, error } = await query;
  if (error) throw new Error(`Failed to load assignments: ${error.message}`);

  const allRows = (raw ?? []) as unknown as AssignmentRow[];
  const rows = activeOnly
    ? allRows.filter((a) => a.due_at === null || new Date(a.due_at).getTime() >= nowMs)
    : allRows;

  // The embedded conversations(...) are gone from the assignment select:
  // embedded resources ride inside one request, so they hit the same PostgREST
  // max-rows cap that was silently truncating them. Fetch them paged, and add
  // student_id + enrollment so the counts are per student, not per
  // conversation.
  const pageClassIds = [...new Set(rows.map((a) => a.class_id).filter(Boolean))] as string[];

  const publishedAssignmentIds = rows.filter((a) => a.status === "published").map((a) => a.id);

  const [conversations, enrollRes, submittedRows, gradedRows] = await Promise.all([
    publishedAssignmentIds.length
      ? fetchAll<ConversationRow>((range) =>
          admin
            .from("conversations")
            .select("id, assignment_id, student_id, status, closed_by", {
              count: range.from === 0 ? "exact" : undefined
            })
            .in("assignment_id", publishedAssignmentIds)
            .order("id")
            .range(range.from, range.to)
        )
      : Promise.resolve([] as ConversationRow[]),
    pageClassIds.length
      ? admin.from("class_students").select("class_id, student_id").in("class_id", pageClassIds)
      : Promise.resolve({ data: [] }),
    // Submissions and grades are looked up by ASSIGNMENT rather than by
    // conversation: there are far fewer assignments than conversations, and one
    // bulk read per table replaces the per-row `grades(...)`/`submissions(count)`
    // embeds that inflated the conversation payload. Drafts never count toward
    // displayed student status totals, so skip their activity queries.
    publishedAssignmentIds.length
      ? fetchAllInChunks<{ conversation_id: string }>(publishedAssignmentIds, (chunk, range) =>
          admin
            .from("submissions")
            .select("conversation_id", { count: range.from === 0 ? "exact" : undefined })
            .in("assignment_id", chunk)
            .order("id")
            .range(range.from, range.to)
        )
      : Promise.resolve([] as { conversation_id: string }[]),
    publishedAssignmentIds.length
      ? fetchAllInChunks<{ conversation_id: string }>(publishedAssignmentIds, (chunk, range) =>
          admin
            .from("grades")
            .select("conversation_id", { count: range.from === 0 ? "exact" : undefined })
            .in("assignment_id", chunk)
            .order("id")
            .range(range.from, range.to)
        )
      : Promise.resolve([] as { conversation_id: string }[])
  ]);

  const submittedIds = new Set(submittedRows.map((row) => row.conversation_id));
  const gradedIds = new Set(gradedRows.map((row) => row.conversation_id));

  const classByAssignment = new Map(rows.map((a) => [a.id, a.class_id]));
  const enrolledByClass = new Map<string, Set<string>>();
  for (const e of (enrollRes.data ?? []) as { class_id: string; student_id: string }[]) {
    const set = enrolledByClass.get(e.class_id) ?? new Set<string>();
    set.add(e.student_id);
    enrolledByClass.set(e.class_id, set);
  }

  // A conversation that already has a grade or a submission counts as activity
  // whatever its media says, so `hasStudentMedia` cannot change its status.
  // Conversations of students who are no longer enrolled are skipped by
  // `homeworkStudentStatuses` anyway, so their media cannot change a count
  // either. What remains is exactly the set whose media decides the outcome.
  const needsMediaScan = conversations
    .filter((c) => !submittedIds.has(c.id) && !gradedIds.has(c.id))
    .filter((c) => {
      const classId = classByAssignment.get(c.assignment_id);
      return Boolean(classId && enrolledByClass.get(classId)?.has(c.student_id));
    })
    .map((c) => c.id);
  const mediaActive = await fetchStudentMediaSubmissions(admin, needsMediaScan);

  return {
    rows,
    conversations,
    enrollments: (enrollRes.data ?? []) as unknown as { class_id: string; student_id: string }[],
    submittedIds: [...submittedIds],
    gradedIds: [...gradedIds],
    mediaActivityIds: [...mediaActive.keys()]
  };
}

export default async function TeacherAssignmentsPage({
  searchParams
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  const { profile, accessToken } = await requireSession(["teacher", "admin"]);
  const { status } = await searchParams;

  // `?status=` means the status cards sent the teacher here. Only that view can
  // be narrowed to active homework; the plain list still needs the full archive.
  const activeRequested = status !== undefined && isTeacherStatusKey(status);
  // eslint-disable-next-line react-hooks/purity
  const nowMs = Date.now();
  const { rows, conversations, enrollments, submittedIds, gradedIds, mediaActivityIds } =
    await loadTeacherAssignments(profile.id, accessToken, activeRequested, nowMs);
  const mediaActive = new Set(mediaActivityIds);
  const submitted = new Set(submittedIds);
  const graded = new Set(gradedIds);

  const enrolledByClass = new Map<string, ReadonlySet<string>>();
  for (const e of enrollments) {
    const set = new Set(enrolledByClass.get(e.class_id) ?? []);
    set.add(e.student_id);
    enrolledByClass.set(e.class_id, set);
  }
  const conversationsByAssignment = new Map<string, ConversationRow[]>();
  for (const c of conversations) {
    const list = conversationsByAssignment.get(c.assignment_id) ?? [];
    list.push(c);
    conversationsByAssignment.set(c.assignment_id, list);
  }
  // A draft was never published, so "لم يسلموا" makes no sense for it —
  // drafts are measured against published homework only.
  const enrolledFor = (a: AssignmentRow) =>
    a.status === "published" ? (enrolledByClass.get(a.class_id) ?? new Set<string>()) : new Set<string>();

  const studentEntries = (a: AssignmentRow) =>
    homeworkStudentStatuses({
      enrolled: enrolledFor(a),
      conversations: (conversationsByAssignment.get(a.id) ?? []).map((c) => ({
        id: c.id,
        student_id: c.student_id,
        status: c.status,
        closed_by: c.closed_by,
        hasGrade: graded.has(c.id),
        hasSubmission: submitted.has(c.id),
        hasStudentMedia: mediaActive.has(c.id)
      })),
      dueAt: a.due_at ?? null,
      nowMs
    });

  const showActiveView = activeRequested;
  const activeTab: TeacherStatusKey = activeRequested ? (status as TeacherStatusKey) : "under_review";

  // Only the active tab renders these rows, so skip the whole computation on
  // the default view instead of building it and discarding it. `studentEntries`
  // is evaluated once per assignment: it used to run twice (totals + size).
  const activeItems: ActiveHomeworkItem[] = showActiveView
    ? rows
        .filter(
          (a) =>
            a.status === "published" &&
            (a.due_at === null || new Date(a.due_at).getTime() >= nowMs) &&
            (conversationsByAssignment.get(a.id) ?? []).some((c) => c.status === "active")
        )
        .map((a) => {
          const entries = studentEntries(a);
          const totals = statusTotals(entries);
          const statusCounts: Partial<Record<TeacherStatusKey, number>> = {};
          for (const [key, count] of totals) statusCounts[key] = count;
          return {
            id: a.id,
            title: a.title,
            className: a.classes?.name ?? null,
            due_at: a.due_at,
            max_grade: a.max_grade,
            total: entries.size,
            statusCounts
          };
        })
    : [];

  const formatDue = (due: string | null) => {
    if (!due) return "بدون موعد";
    return formatAppDate(due);
  };

  return (
    <>
      <PageShell>
        <header className="mb-5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="flex size-10 items-center justify-center rounded-xl bg-primary/12">
              <ClipboardList className="size-5 text-primary" />
            </span>
            <div>
              <h1 className="text-[var(--text-h1)] font-extrabold">
                {showActiveView ? "الواجبات النشطة" : "الواجبات"}
              </h1>
              <p className="mt-0.5 text-sm text-muted-foreground">
                {showActiveView ? "واجبات الأسبوع الحالي فقط" : "تابع تسليمات طلابك لكل واجب"}
              </p>
            </div>
          </div>
          <BackButton fallbackHref="/teacher" />
        </header>

        {showActiveView ? (
          <ActiveHomeworksView items={activeItems} initialTab={activeTab} />
        ) : (
        <div className="grid gap-2.5">
          {rows.map((a) => {
            const isDraft = a.status === "draft";
            const assignmentConversations = conversationsByAssignment.get(a.id) ?? [];
            const entries = isDraft ? new Map() : studentEntries(a);
            const submittedCount = [...entries.values()].filter(studentHasActivity).length;
            const notSubmittedCount = entries.size - submittedCount;
            const hasActiveConversation = !isDraft && assignmentConversations.some((c) => c.status === "active");
            const ended =
              !isDraft &&
              ((a.due_at !== null && new Date(a.due_at).getTime() < nowMs) ||
                (assignmentConversations.length > 0 && !hasActiveConversation));
            return (
              <Link
                key={a.id}
                href={`/teacher/assignments/${a.id}`}
                className="group rounded-[var(--radius-lg)] border border-border/70 bg-card p-4 shadow-card transition-all hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-raise active:translate-y-0"
              >
                <div className="flex items-start gap-3.5">
                  <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                    <FileText className="size-5" />
                  </span>
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-base font-bold">{a.title}</span>
                      <Badge variant={isDraft ? "secondary" : ended ? "secondary" : "success"}>
                        {isDraft ? "مسودة" : ended ? "منتهي" : "نشط"}
                      </Badge>
                    </div>
                    <div className="truncate text-xs text-muted-foreground">
                      {a.classes?.name ? `فصل ${a.classes.name}` : "بدون صف"}
                    </div>
                    <div className="text-xs text-muted-foreground">الدرجة: {a.max_grade} من {a.max_grade}</div>
                    <div className="text-xs text-muted-foreground">اخر موعد للتسليم: {formatDue(a.due_at)}</div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <div className="inline-flex items-center gap-1 rounded-full bg-success/10 px-2.5 py-1 text-xs font-semibold text-success">
                        {submittedCount} طالب سلموا
                      </div>
                      {notSubmittedCount > 0 ? (
                        <div className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-1 text-xs font-semibold text-muted-foreground">
                          {notSubmittedCount} لم يسلموا
                        </div>
                      ) : null}
                    </div>
                  </div>
                  <ChevronUp className="mt-1 size-4 rotate-180 shrink-0 text-muted-foreground" />
                </div>
              </Link>
            );
          })}
          {rows.length === 0 ? (
            <p className="rounded-xl border border-dashed border-border bg-card/50 p-8 text-center text-sm text-muted-foreground">
              لا توجد واجبات بعد.
            </p>
          ) : null}
        </div>
        )}
      </PageShell>
      <AppNav role={profile.role} />
    </>
  );
}
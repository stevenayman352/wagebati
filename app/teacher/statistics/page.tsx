import { cacheLife, cacheTag } from "next/cache";
import { requireSession } from "@/lib/auth";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseTokenClient } from "@/lib/supabase/server";
import { PageShell } from "@/components/page-shell";
import { AppNav } from "@/components/app-nav";
import { BarChart3 } from "lucide-react";
import { BackButton } from "@/components/back-button";
import { fetchStudentMediaSubmissions } from "@/lib/assignment-activity";
import {
  homeworkStudentStatuses,
  statusTotals,
  type StudentHomeworkConversation
} from "@/lib/homework-students";
import { type TeacherStatusKey } from "@/lib/assignment-status";
import { fetchAll, fetchAllInChunks } from "@/lib/supabase/fetch-all";
import {
  TeacherStatistics,
  type HomeworkStat,
  type StatsStudent
} from "@/components/teacher-statistics";

type AssignmentRow = {
  id: string;
  title: string;
  due_at: string | null;
  class_id: string | null;
  teacher?: { full_name: string } | null;
  classes?: { name: string } | null;
};

type ConversationRow = {
  id: string;
  assignment_id: string;
  student_id: string;
  status: string;
  closed_by: string | null;
  student?: { full_name: string; code: string } | null;
};

async function loadTeacherStatistics(profileId: string, sessionToken: string) {
  "use cache: private";
  cacheTag(`statistics:${profileId}`);
  cacheLife({ stale: 60 });

  const userClient = createSupabaseTokenClient(sessionToken);
  // The reads below are scoped explicitly, by the teacher's assignment ids and
  // the conversation ids those assignments own, so they return the rows the
  // row level security policies would allow - without paying for the per-row
  // policy check, which is what makes a 1,600-row read cost seconds. The
  // assignment list itself stays on the caller's token: RLS decides which
  // classes they may see, so no separate membership read is needed.
  const admin = createSupabaseAdminClient();

  const { data: assignmentRows } = await userClient
    .from("assignments")
    .select("id, title, due_at, class_id, created_at, teacher:profiles!assignments_teacher_id_fkey(full_name), classes!inner(name)")
    .eq("status", "published")
    .order("created_at", { ascending: false });

  const assignments = (assignmentRows ?? []) as unknown as AssignmentRow[];

  const classIds = [
    ...new Set(assignments.map((a) => a.class_id).filter((c): c is string => Boolean(c)))
  ];
  const assignmentIds = assignments.map((a) => a.id);

  // Both reads are independent of each other — one is keyed by the assignments'
  // class ids, the other by their own ids — so they run concurrently rather
  // than as two sequential round trips.
  // Conversations are paged: their table outgrew the PostgREST per-request
  // max-rows cap (this project answers 200 OK while dropping rows past 1000).
  const [teacherRowsRes, convRowsRes, enrollRes] = await Promise.all([
    classIds.length
      ? admin
          .from("class_teachers")
          .select("class_id, teacher:profiles!class_teachers_teacher_id_fkey(full_name)")
          .in("class_id", classIds)
      : Promise.resolve({ data: [] as { class_id: string | null; teacher: { full_name: string } | null }[] }),
    assignmentIds.length
      ? fetchAll<ConversationRow>((range) =>
          admin
            .from("conversations")
            .select(
              "id, assignment_id, student_id, status, closed_by, student:profiles!conversations_student_id_fkey(full_name, code)",
              { count: range.from === 0 ? "exact" : undefined }
            )
            .in("assignment_id", assignmentIds)
            .order("id")
            .range(range.from, range.to)
        )
      : Promise.resolve([] as ConversationRow[]),
    classIds.length
      ? admin
          .from("class_students")
          .select("class_id, student_id, student:profiles!class_students_student_id_fkey(full_name, code)")
          .in("class_id", classIds)
      : Promise.resolve({ data: [] })
  ]);

  const teacherByClass = new Map<string, string[]>();
  for (const row of teacherRowsRes.data ?? []) {
    const name = (row.teacher as unknown as { full_name: string } | null)?.full_name;
    if (!row.class_id || !name) continue;
    const list = teacherByClass.get(row.class_id) ?? [];
    list.push(name);
    teacherByClass.set(row.class_id, list);
  }

  // Current enrollment per class (the homework's real students) and a
  // student → profile map so students without a conversation row still have a
  // name and code on the statistics page.
  const enrolledByClass: Record<string, string[]> = {};
  const profiles: Record<string, { name: string; code: string }> = {};
  for (const row of (enrollRes.data ?? []) as unknown as {
    class_id: string;
    student_id: string;
    student: { full_name: string; code: string } | null;
  }[]) {
    (enrolledByClass[row.class_id] ??= []).push(row.student_id);
    if (row.student) {
      profiles[row.student_id] = { name: row.student.full_name ?? "", code: row.student.code ?? "" };
    }
  }

  const conversations = convRowsRes;
  for (const c of conversations) {
    if (c.student && !profiles[c.student_id]) {
      profiles[c.student_id] = { name: c.student.full_name ?? "", code: c.student.code ?? "" };
    }
  }

  const conversationIds = conversations.map((c) => c.id);
  const scopedConversationIds = new Set(conversationIds);
  // All three depend only on the ids, so they share one round trip.
  // Submissions and grades are looked up by ASSIGNMENT: a teacher's
  // assignments are far fewer than their conversations, so the id list that
  // travels in the request URL is one or two chunks instead of a dozen. Every
  // conversation belongs to exactly one of those assignments, so the rows are
  // the same ones — and the conversation filter below keeps the result
  // identical to the conversation query it replaces.
  // The ids are chunked: their list is part of the request URL and a few
  // thousand UUIDs overflow it (PostgREST answers 400 Bad Request), while the
  // rows themselves are paged past the per-request max-rows cap.
  const [submittedIds, gradedIds] = await Promise.all([
    assignmentIds.length
      ? fetchAllInChunks<{ conversation_id: string }>(assignmentIds, (chunk, range) =>
          admin
            .from("submissions")
            .select("conversation_id", { count: range.from === 0 ? "exact" : undefined })
            .in("assignment_id", chunk)
            .order("id")
            .range(range.from, range.to)
        )
      : Promise.resolve([] as { conversation_id: string }[]),
    assignmentIds.length
      ? fetchAllInChunks<{ conversation_id: string }>(assignmentIds, (chunk, range) =>
          admin
            .from("grades")
            .select("conversation_id", { count: range.from === 0 ? "exact" : undefined })
            .in("assignment_id", chunk)
            .order("id")
            .range(range.from, range.to)
        )
      : Promise.resolve([] as { conversation_id: string }[])
  ]);

  const submittedConversationIds = submittedIds
    .map((s) => s.conversation_id)
    .filter((id) => scopedConversationIds.has(id));
  const gradedConversationIds = gradedIds
    .map((g) => g.conversation_id)
    .filter((id) => scopedConversationIds.has(id));

  // A conversation with a grade or a submission is already "activity", so its
  // media cannot change its status. Only the remaining ids need the media
  // scan, which is the largest read on this page.
  const classByAssignment = new Map(assignments.map((a) => [a.id, a.class_id ?? ""]));
  const enrolledSets = new Map(
    Object.entries(enrolledByClass).map(([classId, ids]) => [classId, new Set(ids)])
  );
  const alreadyActive = new Set([...submittedConversationIds, ...gradedConversationIds]);
  const mediaActive = await fetchStudentMediaSubmissions(
    admin,
    conversations
      .filter((c) => !alreadyActive.has(c.id))
      .filter((c) => enrolledSets.get(classByAssignment.get(c.assignment_id) ?? "")?.has(c.student_id))
      .map((c) => c.id)
  );

  return {
    assignments,
    conversations,
    teacherByClass,
    enrolledByClass,
    profiles,
    submittedIds: submittedConversationIds,
    gradedIds: gradedConversationIds,
    mediaActivityIds: [...mediaActive.keys()]
  };
}

export default async function TeacherStatisticsPage() {
  const { profile, accessToken } = await requireSession(["teacher", "admin"]);

  const data = await loadTeacherStatistics(profile.id, accessToken);
  const { assignments, conversations } = data;
  const teacherByClass = data.teacherByClass;

  const submittedIds = new Set(data.submittedIds);
  const gradedIds = new Set(data.gradedIds);
  const mediaActive = new Set(data.mediaActivityIds);

  const enrolledByClass = new Map<string, ReadonlySet<string>>();
  for (const [classId, ids] of Object.entries(data.enrolledByClass)) {
    enrolledByClass.set(classId, new Set(ids));
  }
  const NO_ENROLLMENT: ReadonlySet<string> = new Set();

  // eslint-disable-next-line react-hooks/purity
  const nowMs = Date.now();

  // Group once instead of scanning every conversation per assignment: the
  // filter-inside-map made this page O(assignments × conversations), which is
  // seconds of CPU once the archive grows past a few thousand conversations.
  const conversationsByAssignment = new Map<string, ConversationRow[]>();
  for (const c of conversations) {
    const list = conversationsByAssignment.get(c.assignment_id) ?? [];
    list.push(c);
    conversationsByAssignment.set(c.assignment_id, list);
  }

  const homeworkStats: HomeworkStat[] = assignments.map((a) => {
    const convs = conversationsByAssignment.get(a.id) ?? [];
    const ended =
      (a.due_at !== null && new Date(a.due_at).getTime() < nowMs) ||
      (convs.length > 0 && !convs.some((c) => c.status === "active"));

    const entries = homeworkStudentStatuses({
      enrolled: enrolledByClass.get(a.class_id ?? "") ?? NO_ENROLLMENT,
      conversations: convs.map(
        (c): StudentHomeworkConversation => ({
          id: c.id,
          student_id: c.student_id,
          status: c.status,
          closed_by: c.closed_by,
          hasGrade: gradedIds.has(c.id),
          hasSubmission: submittedIds.has(c.id),
          hasStudentMedia: mediaActive.has(c.id)
        })
      ),
      dueAt: a.due_at,
      nowMs
    });
    const counts = statusTotals(entries);

    const students: Record<TeacherStatusKey, StatsStudent[]> = {
      not_submitted: [],
      under_review: [],
      awaiting_grading: [],
      overdue_not_submitted: [],
      graded: [],
      completed: []
    };
    for (const entry of entries.values()) {
      students[entry.statusKey].push({
        id: entry.studentId,
        conversationId: entry.conversationId
      });
    }

    const teacherNames = teacherByClass.get(a.class_id ?? "") ?? [];
    const ownTeacher = (a.teacher as unknown as { full_name: string } | null)?.full_name;
    if (ownTeacher && !teacherNames.includes(ownTeacher)) teacherNames.push(ownTeacher);

    return {
      id: a.id,
      title: a.title,
      dueAt: a.due_at,
      ended,
      className: a.classes?.name ?? null,
      classId: a.class_id,
      teacherNames,
      counts: Object.fromEntries(counts) as Record<TeacherStatusKey, number>,
      students
    };
  });

  return (
    <>
      <PageShell wide>
        <header className="mb-5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="flex size-10 items-center justify-center rounded-xl bg-primary/12">
              <BarChart3 className="size-5 text-primary" />
            </span>
            <div>
              <h1 className="text-[var(--text-h1)] font-extrabold">إحصائيات الواجبات</h1>
              <p className="mt-0.5 text-sm text-muted-foreground">كل واجب، وأسماء طلابه حسب الحالة</p>
            </div>
          </div>
          <BackButton fallbackHref="/teacher" />
        </header>

        <TeacherStatistics homeworkStats={homeworkStats} profiles={data.profiles} />
      </PageShell>
      <AppNav role={profile.role} />
    </>
  );
}
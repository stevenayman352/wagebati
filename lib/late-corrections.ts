import { cacheLife, cacheTag } from "next/cache";
import { createSupabaseTokenClient } from "@/lib/supabase/server";
import { fetchAll, fetchAllInChunks } from "@/lib/supabase/fetch-all";
import {
  conversationIdsNeedingMediaScan,
  fetchStudentMediaSubmissions,
  type StudentMediaSubmission
} from "@/lib/assignment-activity";
import { fetchGradesForAssignments } from "@/lib/admin-grades";
import { computeAssignmentStatus } from "@/lib/assignment-status";
import { ARABIC_SORT } from "@/lib/grades";

export type LateCorrectionStudent = {
  conversationId: string;
  studentId: string;
  name: string;
  code: string;
  video: boolean;
  voice: boolean;
};

export type LateCorrectionAssignment = {
  id: string;
  title: string;
  dueAt: string | null;
  students: LateCorrectionStudent[];
};

export type LateCorrectionClass = {
  id: string;
  name: string;
  gradeLabel: string;
  teachers: string[];
  assignments: LateCorrectionAssignment[];
};

export type LateCorrections = {
  classes: LateCorrectionClass[];
  pendingStudents: number;
  assignmentCount: number;
};

/** Raw, cacheable inputs of the admin page. Status is computed at render time. */
export type LateCorrectionsSource = {
  nowMs: number;
  classes: {
    id: string;
    name: string;
    gradeLabel: string;
    teachers: string[];
  }[];
  assignments: {
    id: string;
    classId: string;
    title: string;
    dueAt: string | null;
  }[];
  conversations: {
    id: string;
    assignmentId: string;
    studentId: string;
    studentName: string;
    studentCode: string;
    status: string;
    closedBy: string | null;
    hasGrade: boolean;
    hasSubmission: boolean;
    hasStudentMedia: boolean;
    video: boolean;
    voice: boolean;
  }[];
};

type ClassRow = { id: string; name: string; grade_label: string | null };
type TeacherRow = { class_id: string; teacher: { full_name: string | null } | null };
type AssignmentRow = {
  id: string;
  class_id: string;
  title: string;
  due_at: string | null;
};
type ConversationRow = {
  id: string;
  assignment_id: string;
  student_id: string;
  status: string;
  closed_by: string | null;
  submissions?: { count: number }[] | null;
  student?: { full_name: string | null; code: string | null } | null;
};

function sortNames(names: string[]): string[] {
  return [...new Set(names)].sort((a, b) => ARABIC_SORT.compare(a, b));
}

async function loadLateCorrectionsSource(
  adminId: string,
  sessionToken: string
): Promise<Omit<LateCorrectionsSource, "nowMs">> {
  "use cache";
  // The page is a live operational list: student media arrives all day and
  // teacher grading clears rows. A minute of staleness keeps the message scan
  // off every navigation without letting the list drift for long.
  cacheTag(`late-corrections:${adminId}`);
  cacheTag(`grades:${adminId}`);
  cacheTag(`admin-home:${adminId}`);
  cacheLife({ stale: 60, revalidate: 60, expire: 300 });

  const supabase = createSupabaseTokenClient(sessionToken);

  const [classRows, teacherRows, assignmentRows] = await Promise.all([
    fetchAll<ClassRow>((range) =>
      supabase
        .from("classes")
        .select("id, name, grade_label", { count: range.from === 0 ? "exact" : undefined })
        .order("id")
        .range(range.from, range.to)
    ),
    fetchAll<TeacherRow>((range) =>
      supabase
        .from("class_teachers")
        .select("class_id, teacher:profiles!class_teachers_teacher_id_fkey(full_name)", {
          count: range.from === 0 ? "exact" : undefined
        })
        .order("class_id")
        .range(range.from, range.to)
    ),
    fetchAll<AssignmentRow>((range) =>
      supabase
        .from("assignments")
        .select("id, class_id, title, due_at", { count: range.from === 0 ? "exact" : undefined })
        .eq("status", "published")
        .order("id")
        .range(range.from, range.to)
    )
  ]);

  const teachersByClass = new Map<string, string[]>();
  for (const row of teacherRows) {
    const name = row.teacher?.full_name?.trim();
    if (!name) continue;
    const list = teachersByClass.get(row.class_id) ?? [];
    list.push(name);
    teachersByClass.set(row.class_id, list);
  }

  const assignmentIds = assignmentRows.map((row) => row.id);
  const conversationRows = assignmentIds.length
    ? await fetchAllInChunks<ConversationRow>(assignmentIds, (chunk, range) =>
        supabase
          .from("conversations")
          .select(
            "id, assignment_id, student_id, status, closed_by, submissions(count), student:profiles!conversations_student_id_fkey(full_name, code)",
            { count: range.from === 0 ? "exact" : undefined }
          )
          .in("assignment_id", chunk)
          .order("id")
          .range(range.from, range.to)
      )
    : [];

  const gradeRows = await fetchGradesForAssignments(assignmentIds);
  const gradeByConversation = new Map(gradeRows.map((row) => [row.conversation_id, row.grade]));

  const needsMediaScan = conversationIdsNeedingMediaScan(
    conversationRows.map((row) => ({
      id: row.id,
      submissions: row.submissions,
      grades: gradeByConversation.has(row.id) ? { grade: 1 } : null
    }))
  );
  const mediaByConversation = await fetchStudentMediaSubmissions(supabase, needsMediaScan);

  return {
    classes: classRows.map((row) => ({
      id: String(row.id),
      name: String(row.name ?? ""),
      gradeLabel: String(row.grade_label ?? ""),
      teachers: sortNames(teachersByClass.get(String(row.id)) ?? [])
    })),
    assignments: assignmentRows.map((row) => ({
      id: String(row.id),
      classId: String(row.class_id),
      title: String(row.title ?? ""),
      dueAt: row.due_at ?? null
    })),
    conversations: conversationRows.map((row) => {
      const media: StudentMediaSubmission | undefined = mediaByConversation.get(String(row.id));
      return {
        id: String(row.id),
        assignmentId: String(row.assignment_id),
        studentId: String(row.student_id),
        studentName: String(row.student?.full_name ?? "طالب"),
        studentCode: String(row.student?.code ?? ""),
        status: String(row.status),
        closedBy: row.closed_by ?? null,
        // A grade exists even when the conversation embed cannot see the row:
        // grades have their own RLS, so they are read separately above.
        hasGrade: gradeByConversation.has(String(row.id)),
        hasSubmission: (row.submissions?.[0]?.count ?? 0) > 0,
        hasStudentMedia: Boolean(media),
        video: media?.video ?? false,
        voice: media?.voice ?? false
      };
    })
  };
}

/**
 * Every conversation waiting for a grade, grouped class → assignment →
 * student. Only `awaiting_grading` is included: an active homework whose
 * deadline has not passed is still under review, and a completed grade is no
 * longer late.
 *
 * Transferred students are intentionally included: their conversation is
 * historical but the grade is still owed. A conversation the teacher closed
 * explicitly (`closed_by` set) is completed and stays out.
 */
export function groupLateCorrections(source: LateCorrectionsSource): LateCorrections {
  const classById = new Map(source.classes.map((row) => [row.id, row]));
  const assignmentById = new Map(source.assignments.map((row) => [row.id, row]));

  const byClass = new Map<string, Map<string, LateCorrectionStudent[]>>();
  const seen = new Set<string>();

  for (const conversation of source.conversations) {
    const assignment = assignmentById.get(conversation.assignmentId);
    if (!assignment) continue;
    if (!classById.has(assignment.classId)) continue;

    const status = computeAssignmentStatus({
      role: "teacher",
      status: conversation.status,
      closedBy: conversation.closedBy,
      hasGrade: conversation.hasGrade,
      hasSubmission: conversation.hasSubmission,
      hasStudentMedia: conversation.hasStudentMedia,
      dueAt: assignment.dueAt,
      nowMs: source.nowMs
    });
    if (status !== "awaiting_grading") continue;

    // One row per student even if a duplicate conversation ever slips in.
    const dedupeKey = `${conversation.assignmentId}:${conversation.studentId}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    const assignmentsOfClass = byClass.get(assignment.classId) ?? new Map();
    const students = assignmentsOfClass.get(assignment.id) ?? [];
    students.push({
      conversationId: conversation.id,
      studentId: conversation.studentId,
      name: conversation.studentName,
      code: conversation.studentCode,
      video: conversation.video,
      voice: conversation.voice
    });
    assignmentsOfClass.set(assignment.id, students);
    byClass.set(assignment.classId, assignmentsOfClass);
  }

  const classes: LateCorrectionClass[] = [];
  let pendingStudents = 0;
  let assignmentCount = 0;

  for (const [classId, assignmentsOfClass] of byClass) {
    const classInfo = classById.get(classId);
    if (!classInfo) continue;

    const assignments: LateCorrectionAssignment[] = [...assignmentsOfClass.entries()]
      .map(([assignmentId, students]) => {
        const assignment = assignmentById.get(assignmentId);
        return {
          id: assignmentId,
          title: assignment?.title ?? "",
          dueAt: assignment?.dueAt ?? null,
          students: students.sort(
            (a, b) =>
              ARABIC_SORT.compare(a.name, b.name) ||
              ARABIC_SORT.compare(a.code, b.code) ||
              a.conversationId.localeCompare(b.conversationId)
          )
        };
      })
      .sort((a, b) => {
        const aTime = a.dueAt ? Date.parse(a.dueAt) : Number.POSITIVE_INFINITY;
        const bTime = b.dueAt ? Date.parse(b.dueAt) : Number.POSITIVE_INFINITY;
        if (aTime !== bTime) return aTime - bTime;
        return ARABIC_SORT.compare(a.title, b.title);
      });

    pendingStudents += assignments.reduce((sum, assignment) => sum + assignment.students.length, 0);
    assignmentCount += assignments.length;

    classes.push({
      id: classInfo.id,
      name: classInfo.name,
      gradeLabel: classInfo.gradeLabel,
      teachers: classInfo.teachers,
      assignments
    });
  }

  classes.sort(
    (a, b) => ARABIC_SORT.compare(a.name, b.name) || ARABIC_SORT.compare(a.gradeLabel, b.gradeLabel)
  );

  return { classes, pendingStudents, assignmentCount };
}

export async function loadLateCorrections(
  adminId: string,
  sessionToken: string
): Promise<LateCorrectionsSource> {
  const source = await loadLateCorrectionsSource(adminId, sessionToken);
  return { ...source, nowMs: Date.now() };
}

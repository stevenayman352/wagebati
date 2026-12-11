import { cacheLife, cacheTag } from "next/cache";
import { createSupabaseTokenClient } from "@/lib/supabase/server";
import { fetchAll } from "@/lib/supabase/fetch-all";
import {
  conversationIdsNeedingMediaScan,
  fetchStudentMediaSubmissions
} from "@/lib/assignment-activity";

export type RosterConversationRow = {
  id: string;
  student_id: string;
  status: string;
  closed_by: string | null;
  last_message_at: string | null;
  student?: { full_name: string; code: number } | null;
  grades?: { grade: number } | null;
  submissions?: { count: number }[] | null;
};

export type RosterAssignment = {
  id: string;
  title: string;
  instructions: string | null;
  max_grade: number;
  due_at: string | null;
  status: string;
  classes?: { name: string; id: string } | null;
};

export async function loadTeacherAssignmentRoster(
  profileId: string,
  assignmentId: string,
  sessionToken: string
) {
  "use cache";
  cacheTag(`assignments:${profileId}`);
  cacheLife({ stale: 300, revalidate: 60, expire: 3600 });

  const supabase = createSupabaseTokenClient(sessionToken);

  const { data: assignmentData } = await supabase
    .from("assignments")
    .select("id, title, instructions, max_grade, due_at, status, classes!inner(name, id)")
    .eq("id", assignmentId)
    .single();
  if (!assignmentData) return null;
  const assignment = assignmentData as unknown as RosterAssignment;

  const classId = assignment.classes?.id;

  // Enrollment drives the student list; conversations (paged past the
  // PostgREST max-rows cap) only carry the status of students who opened the
  // homework. Both runs start once the class id is known.
  const [convRows, enrollRes] = await Promise.all([
    fetchAll<RosterConversationRow>((range) =>
      supabase
        .from("conversations")
        .select(
          "id, student_id, status, closed_by, last_message_at, student:profiles!conversations_student_id_fkey(full_name, code), grades(grade), submissions(count)",
          { count: range.from === 0 ? "exact" : undefined }
        )
        .eq("assignment_id", assignmentId)
        .order("updated_at", { ascending: false })
        .order("id", { ascending: false })
        .range(range.from, range.to)
    ),
    classId
      ? supabase
          .from("class_students")
          .select("student_id, student:profiles!class_students_student_id_fkey(full_name, code)")
          .eq("class_id", classId)
      : Promise.resolve({ data: [] })
  ]);

  const needsMediaScan = conversationIdsNeedingMediaScan(convRows);

  const mediaActivity = await fetchStudentMediaSubmissions(supabase, needsMediaScan);
  const submittedConversationIds = convRows
    .filter((r) => (r.submissions?.[0]?.count ?? 0) > 0)
    .map((r) => r.id);

  return {
    assignment,
    rows: convRows,
    enrollments: (enrollRes.data ?? []) as unknown as {
      student_id: string;
      student: { full_name: string; code: number } | null;
    }[],
    submittedConversationIds,
    mediaActivityIds: [...mediaActivity.keys()]
  };
}

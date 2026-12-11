import Link from "next/link";
import { cacheLife, cacheTag } from "next/cache";
import { connection } from "next/server";
import { ActionForm } from "@/components/action-form";
import { LogoutButton } from "@/components/logout-button";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PageShell } from "@/components/page-shell";
import { AppNav } from "@/components/app-nav";
import { ClassTile } from "@/components/class-tile";
import { NotificationGate } from "@/components/notification-gate";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  createAssignmentAction
} from "@/app/actions/teacher";
import { DueDateInputs } from "@/components/due-date-inputs";
import { InstructionsWithLinks } from "@/components/instructions-with-links";
import { requireSession } from "@/lib/auth";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseTokenClient } from "@/lib/supabase/server";
import { fetchStudentMediaSubmissions } from "@/lib/assignment-activity";
import {
  cardStatusCounts,
  homeworkStudentStatuses,
  mergeStudentCardStatuses,
  statusTotals,
  type HomeworkStudentEntry,
  type StudentCardStatus,
  type StudentHomeworkConversation
} from "@/lib/homework-students";
import { STATUS_LABEL, type TeacherStatusKey } from "@/lib/assignment-status";
import { cn } from "@/lib/utils";
import { fetchAll, fetchAllInChunks } from "@/lib/supabase/fetch-all";
import { formatAppDate } from "@/lib/dates";
import { CheckCircle2, Plus, Users, FileText, Paperclip, Mail, Hash, ShieldCheck, ClipboardCheck, Clock3, XCircle, BarChart3 } from "lucide-react";

type Row = {
  id: string;
  title: string;
  due_at: string | null;
  max_grade: number;
  status: string;
  published_at: string | null;
  created_at: string;
  class_id: string;
  classes?: { name?: string } | null;
  assignment_attachments?: { count: number }[] | null;
};

type DashboardConversation = {
  id: string;
  student_id: string;
  status: string;
  closed_by: string | null;
  assignment_id: string;
};

function formatDate(value: string | null) {
  return formatAppDate(value);
}

async function loadTeacherDashboard(profileId: string, sessionToken: string, nowMs: number) {
  "use cache: private";
  cacheTag(`teacher-dashboard:${profileId}`);
  cacheLife({ stale: 60 });

  const userClient = createSupabaseTokenClient(sessionToken);
  // The reads that are only ever looked up by ids obtained from an RLS-scoped
  // read go through the service-role client: the per-row policy check is what
  // makes a 1,600-row read cost seconds, and the ids below already prove
  // ownership. Everything that decides *what* the caller may see (the classes
  // and the assignments) still goes through their own token.
  const admin = createSupabaseAdminClient();

  // `classes` and `assignments` are RLS-scoped to the caller, so a teacher only
  // receives their own classes (an admin receives everything). Deriving the
  // class ids from that response removes a separate `class_teachers` round
  // trip, and restricting assignments to open, published homework means the
  // dashboard stops loading the entire historical archive.
  const [classesRes, assignmentsRes] = await Promise.all([
    userClient.from("classes").select("id, name, grade_label").order("name"),
    userClient
      .from("assignments")
      .select(
        "id, title, due_at, max_grade, status, published_at, created_at, class_id, classes!inner(name), assignment_attachments(count)"
      )
      .eq("status", "published")
      .order("created_at", { ascending: true })
  ]);

  const classIds = (classesRes.data ?? []).map((c) => c.id as string);
  const candidateAssignments = (assignmentsRes.data ?? []) as unknown as Row[];
  // Past-due published assignments are always excluded from activeRows below,
  // regardless of conversation state. Skip their conversation/activity reads to
  // avoid scanning archive homework while preserving semantics.
  const activeCandidateAssignmentIds = candidateAssignments
    .filter((a) => a.due_at === null || new Date(a.due_at).getTime() >= nowMs)
    .map((a) => a.id);
  const assignmentById = new Map(candidateAssignments.map((a) => [a.id, a]));
  const EMPTY_ID = "00000000-0000-0000-0000-000000000000";

  const enrollRes = await admin
    .from("class_students")
    .select("class_id, student_id")
    .in("class_id", classIds.length ? classIds : [EMPTY_ID]);

  const enrolledByClass = new Map<string, Set<string>>();
  for (const e of (enrollRes.data ?? []) as { class_id: string; student_id: string }[]) {
    const set = enrolledByClass.get(e.class_id) ?? new Set<string>();
    set.add(e.student_id);
    enrolledByClass.set(e.class_id, set);
  }

  // Only conversations belonging to assignments that could still be active are
  // fetched. Past-due published homework is excluded by activeRows regardless of
  // conversation status, so skipping it preserves semantics and cuts archive reads.
  const convRows = activeCandidateAssignmentIds.length
    ? await fetchAll<DashboardConversation>((range) =>
        admin
          .from("conversations")
          .select("id, student_id, status, closed_by, assignment_id", {
            count: range.from === 0 ? "exact" : undefined
          })
          .in("assignment_id", activeCandidateAssignmentIds)
          .order("id")
          .range(range.from, range.to)
      )
    : [];

  const conversationIds = convRows.map((c) => c.id);
  const scopedConversationIds = new Set(conversationIds);

  // Only active homework affects dashboard cards/lists. Narrow submissions,
  // grades, and message scans to conversations belonging to active assignments.
  const activeStatusByAssignment = new Map<string, boolean>();
  for (const c of convRows) {
    const aid = c.assignment_id;
    if (!aid) continue;
    if (c.status === "active") activeStatusByAssignment.set(aid, true);
    else if (!activeStatusByAssignment.has(aid)) activeStatusByAssignment.set(aid, false);
  }
  const activeAssignmentIds = new Set(
    candidateAssignments
      .filter((r) => {
        if (r.status !== "published") return false;
        if (r.due_at !== null && new Date(r.due_at).getTime() < nowMs) return false;
        if (activeStatusByAssignment.get(r.id) === false) return false;
        return true;
      })
      .map((r) => r.id)
  );
  const activeAssignmentIdList = [...activeAssignmentIds];

  // Submissions and grades are looked up by ASSIGNMENT rather than by
  // conversation: a teacher's assignments are far fewer than their
  // conversations (tens against thousands), and every conversation belongs to
  // exactly one of those assignments.
  const [submittedRows, gradedRows] = await Promise.all([
    activeAssignmentIdList.length
      ? fetchAllInChunks<{ conversation_id: string }>(activeAssignmentIdList, (chunk, range) =>
          admin
            .from("submissions")
            .select("conversation_id", { count: range.from === 0 ? "exact" : undefined })
            .in("assignment_id", chunk)
            .order("id")
            .range(range.from, range.to)
        )
      : Promise.resolve([] as { conversation_id: string }[]),
    activeAssignmentIdList.length
      ? fetchAllInChunks<{ conversation_id: string }>(activeAssignmentIdList, (chunk, range) =>
          admin
            .from("grades")
            .select("conversation_id", { count: range.from === 0 ? "exact" : undefined })
            .in("assignment_id", chunk)
            .order("id")
            .range(range.from, range.to)
        )
      : Promise.resolve([] as { conversation_id: string }[])
  ]);

  const submittedIds = submittedRows
    .map((s) => s.conversation_id)
    .filter((id) => scopedConversationIds.has(id));
  const gradedIds = gradedRows
    .map((g) => g.conversation_id)
    .filter((id) => scopedConversationIds.has(id));

  // A conversation with a grade or a submission already counts as activity, so
  // its messages cannot change its status; scan only the rest. Conversations of
  // students who are no longer enrolled are skipped by `homeworkStudentStatuses`
  // anyway, so their messages cannot change a card either.
  const alreadyActive = new Set([...submittedIds, ...gradedIds]);
  const scanIds = convRows
    .filter((c) => activeAssignmentIds.has(c.assignment_id) && !alreadyActive.has(c.id))
    .filter((c) => {
      const classId = assignmentById.get(c.assignment_id)?.class_id;
      return Boolean(classId && enrolledByClass.get(classId)?.has(c.student_id));
    })
    .map((c) => c.id);
  const mediaActive = await fetchStudentMediaSubmissions(admin, scanIds);

  return {
    classTeacherIds: classIds,
    classes: classesRes.data ?? [],
    conversations: convRows,
    assignments: candidateAssignments,
    enrollments: enrollRes.data ?? [],
    submittedIds,
    gradedIds,
    mediaActivityIds: [...mediaActive.keys()]
  };
}

export default async function TeacherPage({
  searchParams
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const { profile, accessToken } = await requireSession(["teacher", "admin"]);
  await connection();
  // eslint-disable-next-line react-hooks/purity -- connection() marks request-time; nowMs is per-request status boundary.
  const nowMs = Date.now();
  const { tab } = await searchParams;

  if (tab === "account") {
    return (
      <>
        <PageShell wide>
          <div className="rounded-[var(--radius-lg)] border border-border/70 bg-card p-6 shadow-card">
            <div className="mb-5 flex items-center gap-4">
              <div className="flex size-14 items-center justify-center rounded-full bg-primary/12 text-2xl font-extrabold text-primary">
                {profile.full_name?.charAt(0) ?? "م"}
              </div>
              <div>
                <h1 className="text-xl font-extrabold">{profile.full_name}</h1>
                <p className="text-sm text-muted-foreground">مُدرّس</p>
              </div>
            </div>
            <div className="grid gap-3 text-sm">
              <div className="flex items-center gap-3 text-muted-foreground">
                <Mail className="size-4 shrink-0 text-primary" />
                <span className="truncate">{profile.email}</span>
              </div>
              <div className="flex items-center gap-3 text-muted-foreground">
                <Hash className="size-4 shrink-0 text-primary" />
                <span>الكود: {profile.code}</span>
              </div>
              <div className="flex items-center gap-3 text-muted-foreground">
                <ShieldCheck className="size-4 shrink-0 text-primary" />
                <span>الدور: {profile.role === "admin" ? "إدارة" : "مُدرّس"}</span>
              </div>
            </div>
            <div className="mt-6">
              <LogoutButton />
            </div>
          </div>
        </PageShell>
        <AppNav role={profile.role} />
      </>
    );
  }

  const data = await loadTeacherDashboard(profile.id, accessToken, nowMs);

  const classIds = data.classTeacherIds;
  const classIdSet = new Set(classIds);

  const assignmentById = new Map((data.assignments as unknown as Row[]).map((a) => [a.id, a]));
  const conversations = (data.conversations as DashboardConversation[]).filter((c) => {
    const classId = assignmentById.get(c.assignment_id)?.class_id;
    return Boolean(classId && classIdSet.has(classId));
  });
  const classes = data.classes as { id: string; name: string; grade_label: string }[];

  const rows = data.assignments as unknown as Row[];

  const activeStatusByAssignment = new Map<string, boolean>();
  for (const c of conversations) {
    const aid = c.assignment_id;
    if (!aid) continue;
    if (c.status === "active") activeStatusByAssignment.set(aid, true);
    else if (!activeStatusByAssignment.has(aid)) activeStatusByAssignment.set(aid, false);
  }

  const activeRows = rows.filter((r) => {
    if (r.status !== "published") return false;
    if (r.due_at !== null && new Date(r.due_at).getTime() < nowMs) return false;
    if (activeStatusByAssignment.get(r.id) === false) return false;
    return true;
  });

  const submittedIds = new Set(data.submittedIds);
  const gradedIds = new Set(data.gradedIds);
  const mediaActive = new Set(data.mediaActivityIds);

  const activeAssignmentIds = new Set(activeRows.map((r) => r.id));
  // Classes with at least one active homework: only these contribute students
  // to the dashboard cards, so only these show a student count in the list.
  const activeClassIds = new Set(activeRows.map((r) => r.class_id));

  // The class tile stays green until the LAST active homework ends, so keep the
  // latest deadline per class. A homework without a deadline never expires, so
  // it pins the class green.
  const activeDueByClass = new Map<string, number | null>();
  for (const a of activeRows) {
    const dueMs = a.due_at ? new Date(a.due_at).getTime() : null;
    if (!activeDueByClass.has(a.class_id)) {
      activeDueByClass.set(a.class_id, dueMs);
      continue;
    }
    const current = activeDueByClass.get(a.class_id) ?? null;
    activeDueByClass.set(a.class_id, dueMs === null || current === null ? null : Math.max(current, dueMs));
  }
  const conversationsByAssignment = new Map<string, DashboardConversation[]>();
  for (const c of conversations) {
    const aid = c.assignment_id;
    if (!aid || !activeAssignmentIds.has(aid)) continue;
    const list = conversationsByAssignment.get(aid) ?? [];
    list.push(c);
    conversationsByAssignment.set(aid, list);
  }

  // Students currently in each class — the same number the class badges show.
  const enrolledByClass = new Map<string, Set<string>>();
  for (const e of data.enrollments as { class_id: string; student_id: string }[]) {
    const set = enrolledByClass.get(e.class_id) ?? new Set<string>();
    set.add(e.student_id);
    enrolledByClass.set(e.class_id, set);
  }
  const NO_ENROLLMENT: ReadonlySet<string> = new Set();

  // Count students, not conversations: each student carries exactly one
  // homework status per active homework, transferred students stay attached
  // to the class they left (skipped), and students who never opened the
  // homework surface as not_submitted instead of vanishing.
  const entriesByHomework: HomeworkStudentEntry[][] = [];
  const needsByAssignment = new Map<string, number>();
  for (const a of activeRows) {
    const entries = homeworkStudentStatuses({
      enrolled: enrolledByClass.get(a.class_id) ?? NO_ENROLLMENT,
      conversations: (conversationsByAssignment.get(a.id) ?? []).map(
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
    entriesByHomework.push([...entries.values()]);
    const totals = statusTotals(entries);
    const needs =
      (totals.get("under_review") ?? 0) + (totals.get("awaiting_grading") ?? 0);
    if (needs > 0) needsByAssignment.set(a.id, needs);
  }

  // The five cards count STUDENTS, not (homework, student) pairs: a student in
  // three active homeworks used to be added three times. Merging keeps the
  // most urgent status per student, and classes without an active homework
  // never enter `entriesByHomework`, so their students are not counted.
  const statusCounts = cardStatusCounts(mergeStudentCardStatuses(entriesByHomework));

  const studentCounts = new Map<string, number>();
  for (const e of data.enrollments as { class_id: string }[]) {
    studentCounts.set(e.class_id, (studentCounts.get(e.class_id) ?? 0) + 1);
  }
  const MAIN_STATUSES: StudentCardStatus[] = [
    "under_review",
    "not_submitted",
    "awaiting_grading",
    "graded",
    "completed"
  ];
  const statusCardTone: Record<TeacherStatusKey, string> = {
    not_submitted: "bg-muted text-muted-foreground",
    under_review: "bg-primary/10 text-primary",
    awaiting_grading: "bg-warning/15 text-warning-foreground",
    overdue_not_submitted: "bg-destructive/10 text-destructive",
    graded: "bg-success/12 text-success",
    completed: "bg-secondary text-secondary-foreground"
  };
  const statusCardIcon: Record<TeacherStatusKey, typeof ClipboardCheck> = {
    not_submitted: Clock3,
    under_review: ClipboardCheck,
    awaiting_grading: ClipboardCheck,
    overdue_not_submitted: XCircle,
    graded: CheckCircle2,
    completed: CheckCircle2
  };

  return (
    <NotificationGate>
      <>
      <PageShell wide>
        <header className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="mt-3 font-amiri text-3xl font-bold">أهلًا يا {profile.full_name?.trim().split(/\s+/).slice(0, 2).join(" ") ?? "مُدرّس"}</h1>
          </div>
        </header>

        {/* Status cards */}
        <section className="mb-8 rounded-2xl border border-border/70 bg-card p-4 shadow-card sm:p-6">
          <div className="mb-5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="flex size-10 items-center justify-center rounded-xl bg-primary/10 ring-1 ring-primary/10">
                <BarChart3 className="size-4 text-primary" />
              </span>
              <div>
                <h2 className="text-[var(--text-h2)] font-bold">إحصائيات الواجبات</h2>
                <p className="text-xs text-muted-foreground">الواجبات النشطة فقط</p>
              </div>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
            {MAIN_STATUSES.map((key, i) => {
              const Icon = statusCardIcon[key];
              const wide = key === "under_review";
              return (
                <Link
                  key={key}
                  href={`/teacher/assignments?status=${key}`}
                  style={{ animationDelay: `${i * 45}ms` }}
                  className={cn(
                    "group relative overflow-hidden rounded-2xl border p-4 shadow-[0_1px_2px_oklch(0.25_0.03_258/0.04)] transition-all duration-200 animate-slide-up hover:-translate-y-0.5 hover:shadow-raise focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/35 active:translate-y-0",
                    wide
                      ? "col-span-2 border-primary/20 bg-gradient-to-l from-primary/[0.09] via-accent/20 to-card"
                      : "border-border/70 bg-background/60 hover:bg-card"
                  )}
                >
                  <div className={cn("flex items-start justify-between gap-3", wide && "mb-3")}>
                    <span
                      className={cn(
                        "flex shrink-0 items-center justify-center rounded-xl transition-transform duration-200 group-hover:scale-[1.03]",
                        statusCardTone[key],
                        wide ? "size-12" : "size-10"
                      )}
                    >
                      <Icon className={wide ? "size-5" : "size-[1.1rem]"} />
                    </span>
                    <span
                      className={cn(
                        "font-extrabold leading-none tabular-nums tracking-tight",
                        wide ? "text-[2.6rem]" : "text-[1.75rem]"
                      )}
                    >
                      {statusCounts.get(key) ?? 0}
                    </span>
                  </div>
                  <p className={cn("font-semibold text-muted-foreground", wide ? "text-sm" : "mt-3 text-xs")}>
                    {STATUS_LABEL[key]}
                  </p>
                </Link>
              );
            })}
          </div>
        </section>

        <div className="grid gap-6 lg:grid-cols-3">
          {/* Main column: assignments */}
          <div className="lg:col-span-2">
            <section className="mb-6">
              <div className="mb-4 flex items-center gap-3">
                <span className="flex size-9 items-center justify-center rounded-xl bg-primary/10 ring-1 ring-primary/10">
                  <FileText className="size-4 text-primary" />
                </span>
                <div>
                  <h2 className="text-[var(--text-h2)] font-bold">الواجبات النشطة</h2>
                  <p className="text-xs text-muted-foreground">آخر الواجبات التي تحتاج متابعة الآن</p>
                </div>
              </div>
              <div className="grid gap-3">
                {activeRows.map((a, i) => (
                  <div key={a.id} style={{ animationDelay: `${i * 45}ms` }} className="animate-slide-up rounded-2xl border border-border/70 bg-card p-4 shadow-card transition-all duration-200 hover:border-primary/20 hover:shadow-raise sm:p-5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="line-clamp-2 min-w-0 break-words text-base font-bold leading-snug">
                            {a.title}
                          </span>
                          <Badge variant="success">نشط</Badge>
                          {(() => {
                            const n = needsByAssignment.get(a.id) ?? 0;
                            return n > 0 ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-warning/12 px-2.5 py-1 text-[0.7rem] font-semibold text-warning-foreground ring-1 ring-warning/20">
                                بحاجة متابعة {n}
                              </span>
                            ) : null;
                          })()}
                        </div>
                        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                          <span className="font-medium text-foreground/75">{a.classes?.name}</span>
                          {a.assignment_attachments?.[0]?.count ? (
                            <span className="inline-flex items-center gap-1">
                              <Paperclip className="size-3" /> {a.assignment_attachments[0].count} مرفق
                            </span>
                          ) : null}
                        </div>
                      </div>
                      <div className="shrink-0 rounded-xl bg-muted/50 px-3 py-2 text-left text-[0.72rem] leading-relaxed text-muted-foreground ring-1 ring-border/50">
                        آخر موعد: {formatDate(a.due_at)}<br />
                        الدرجة: {a.max_grade}
                      </div>
                    </div>
                    <div className="mt-4 flex flex-wrap gap-2">
                      <Button asChild variant="outline" size="sm">
                        <Link href={`/teacher/assignments/${a.id}`}>متابعة الواجب</Link>
                      </Button>
                    </div>
                  </div>
                ))}
                {activeRows.length === 0 ? (
                  <p className="rounded-2xl border border-dashed border-border bg-muted/20 p-8 text-center text-sm leading-relaxed text-muted-foreground">
                    لا توجد واجبات نشطة بعد. أنشئ واجبًا من الأسفل.
                  </p>
                ) : null}
              </div>
            </section>
          </div>

          {/* Side column: classes + new assignment */}
          <div className="space-y-6">
            <section className="rounded-2xl border border-border/70 bg-card p-5 shadow-card">
              <div className="mb-4 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <span className="flex size-9 items-center justify-center rounded-xl bg-primary/10 ring-1 ring-primary/10">
                    <Users className="size-4 text-primary" />
                  </span>
                  <h2 className="font-bold">الصفوف</h2>
                </div>
                <Badge variant="secondary">{(classes ?? []).length}</Badge>
              </div>
              <div className="grid gap-2.5">
                {(classes ?? []).map((c) => (
                  <ClassTile
                    key={c.id}
                    href={`/teacher/classes/${c.id}`}
                    name={c.name}
                    studentCount={studentCounts.get(c.id) ?? 0}
                    active={activeClassIds.has(c.id)}
                    dueAtMs={activeClassIds.has(c.id) ? activeDueByClass.get(c.id) ?? null : null}
                  />
                ))}
                {(classes ?? []).length === 0 ? <p className="rounded-xl bg-muted/30 p-4 text-sm text-muted-foreground">لا توجد صفوف.</p> : null}
              </div>
            </section>
          </div>
        </div>

        {/* New assignment */}
        <section className="rounded-2xl border border-primary/15 bg-gradient-to-b from-primary/[0.045] to-card p-5 shadow-card sm:p-6">
          <div className="mb-5 flex items-center gap-3">
            <span className="flex size-10 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-[0_6px_16px_-8px_oklch(0.5_0.2_262/0.7)]">
              <Plus className="size-4" />
            </span>
            <div>
              <h2 className="text-[var(--text-h2)] font-bold">واجب جديد</h2>
              <p className="text-xs text-muted-foreground">أنشئ واجبًا جديدًا وحدد الصف والموعد والدرجة.</p>
            </div>
          </div>
          {classIds !== null && classes?.length === 0 ? (
            <p className="rounded-xl bg-destructive/10 px-3 py-2 text-sm text-destructive">لم تُربط بأي صف بعد. اطلب من الإدارة ربطك بصنف.</p>
          ) : (
            <ActionForm action={createAssignmentAction} className="grid gap-4 md:grid-cols-2" submitLabel="نشر الواجب">
              <div className="grid gap-2">
                <Label htmlFor="classId">الصف</Label>
                <select id="classId" name="classId" className="h-10 rounded-xl border border-input bg-background/80 px-3 text-sm shadow-[0_1px_2px_oklch(0.25_0.03_258/0.03)] outline-none transition-[border-color,box-shadow] focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/20" required>
                  {(classes ?? []).map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </div>
              <div className="grid gap-2">
                <Label htmlFor="title">عنوان الواجب</Label>
                <Input id="title" name="title" placeholder="مثال: مراجعة الدرس الأول" required />
              </div>
              <InstructionsWithLinks />
              <DueDateInputs />
              <div className="grid gap-2">
                <Label htmlFor="maxGrade">الدرجة العظمى</Label>
                <Input id="maxGrade" name="maxGrade" type="number" min="0.5" max="1000" step="0.5" defaultValue="10" />
              </div>
            </ActionForm>
          )}
        </section>
      </PageShell>
      <AppNav role={profile.role} />
      </>
    </NotificationGate>
  );
}

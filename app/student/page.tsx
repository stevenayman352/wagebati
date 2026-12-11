import { LogoutButton } from "@/components/logout-button";
import { connection } from "next/server";
import { AppNav } from "@/components/app-nav";
import { PageShell } from "@/components/page-shell";
import { AssignmentItem } from "@/components/assignment-item";
import { cacheLife, cacheTag } from "next/cache";
import { requireSession } from "@/lib/auth";
import { createSupabaseTokenClient } from "@/lib/supabase/server";
import { NotificationGate } from "@/components/notification-gate";
import {
  conversationIdsNeedingMediaScan,
  fetchStudentMediaSubmissions
} from "@/lib/assignment-activity";
import { isAssignmentVisibleToStudent } from "@/lib/student-visibility";
import {
  computeAssignmentStatus,
  STATUS_LABEL,
  STUDENT_STATUSES,
  type StudentStatusKey
} from "@/lib/assignment-status";
import { Home, Mail, Hash } from "lucide-react";
import { cn } from "@/lib/utils";

type Row = {
  id: string;
  status: string;
  closed_by: string | null;
  closed_at: string | null;
  grades?: { grade: number } | null;
  submissions?: { count: number }[] | null;
  assignment?: {
    title?: string;
    instructions?: string | null;
    due_at?: string | null;
    max_grade?: number;
    status?: string;
    class_id?: string;
    published_at?: string | null;
    created_at?: string;
    classes?: { name?: string } | null;
  } | null;
};

const GROUP_ACCENT: Record<StudentStatusKey, string> = {
  not_submitted: "text-muted-foreground bg-muted border-border",
  under_review: "text-primary bg-primary/10 border-primary/20",
  submitted: "text-success bg-success/12 border-success/20",
  missed: "text-destructive bg-destructive/10 border-destructive/20",
  completed: "text-foreground/90 bg-secondary border-foreground/20"
};

const STATUS_TITLES = {
  not_submitted: STATUS_LABEL.not_submitted,
  under_review: STATUS_LABEL.under_review,
  submitted: STATUS_LABEL.submitted,
  missed: STATUS_LABEL.missed,
  completed: STATUS_LABEL.completed
} as const;

async function loadStudentDashboard(studentId: string, sessionToken: string) {
  "use cache: private";
  cacheTag(`student-dashboard:${studentId}`);
  cacheLife({ stale: 60 });

  const supabase = createSupabaseTokenClient(sessionToken);

  const [convRes, enrollRes] = await Promise.all([
    supabase
      .from("conversations")
      .select(
        "id, status, closed_by, closed_at, grades(grade), submissions(count), assignment:assignments!inner(title, instructions, due_at, max_grade, status, class_id, published_at, created_at, classes!inner(name))"
      )
      .eq("student_id", studentId)
      .order("created_at", { ascending: false }),
    // Current class memberships. `created_at` is when the student joined the
    // class (a transfer deletes the old row and inserts the new one), which is
    // what decides whether homework published earlier belongs to them.
    supabase.from("class_students").select("class_id, created_at").eq("student_id", studentId)
  ]);
  const rows = (convRes.data ?? []) as unknown as Row[];

  // Plain record rather than a Map: the loader is cached and the value has to
  // stay serialisable.
  const joinedByClass: Record<string, string> = {};
  for (const e of (enrollRes.data ?? []) as { class_id: string; created_at: string }[]) {
    joinedByClass[e.class_id] = e.created_at;
  }

  // A row with a grade or a submission already counts as activity, so its
  // media cannot change its status; scan only the rest. On top of that, the
  // page's visibility rule hides every assignment that is not published or
  // whose class the student is no longer in (the transferred-student backfill
  // case) regardless of activity, so scanning media for those rows cannot
  // change anything either.
  const needsMediaScan = conversationIdsNeedingMediaScan(
    rows,
    (r) => {
      const a = r.assignment;
      return a?.status === "published" && Boolean(joinedByClass[a.class_id ?? ""]);
    }
  );
  const mediaActive = await fetchStudentMediaSubmissions(supabase, needsMediaScan);

  return {
    rows,
    joinedByClass,
    mediaActivityIds: [...mediaActive.keys()]
  };
}

export default async function StudentPage({
  searchParams
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const { profile, accessToken } = await requireSession(["student"]);
  await connection();
  const { tab } = await searchParams;

  if (tab === "account") {
    return (
      <>
        <PageShell wide>
          <div className="rounded-[var(--radius-lg)] border border-border/70 bg-card p-6 shadow-card">
            <div className="mb-5 flex items-center gap-4">
              <div className="flex size-14 items-center justify-center rounded-full bg-primary/12 text-2xl font-extrabold text-primary">
                {profile.full_name?.charAt(0) ?? "و"}
              </div>
              <div>
                <h1 className="text-xl font-extrabold">{profile.full_name}</h1>
                <p className="text-sm text-muted-foreground">طلب</p>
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
            </div>
            <div className="mt-6">
              <LogoutButton />
            </div>
          </div>
        </PageShell>
        <AppNav role="student" />
      </>
    );
  }

  const data = await loadStudentDashboard(profile.id, accessToken);
  const mediaActive = new Set(data.mediaActivityIds);

  // eslint-disable-next-line react-hooks/purity
  const nowMs = Date.now();

  // Homework is only shown for classes the student is in right now, and only
  // if it did not already end before they joined that class. A transfer used
  // to backfill a conversation for every published assignment of the new
  // class, which made months of old homework appear as "لم يسلم بعد".
  const rows = data.rows
    .filter((r) => {
      const a = r.assignment;
      if (!a) return false;
      const grade = r.grades?.grade;
      return isAssignmentVisibleToStudent({
        assignmentStatus: a.status ?? "",
        dueAt: a.due_at ?? null,
        publishedAt: a.published_at ?? null,
        createdAt: a.created_at ?? "",
        joinedAt: data.joinedByClass[a.class_id ?? ""] ?? null,
        hasActivity:
          (grade !== undefined && grade !== null) ||
          (r.submissions?.[0]?.count ?? 0) > 0 ||
          mediaActive.has(r.id)
      });
    })
    .sort((a, b) => {
      const aTime = Date.parse(a.assignment?.created_at ?? "");
      const bTime = Date.parse(b.assignment?.created_at ?? "");
      return (Number.isFinite(aTime) ? aTime : 0) - (Number.isFinite(bTime) ? bTime : 0);
    });

  const statusOf = new Map<string, StudentStatusKey>();
  for (const r of rows) {
    const grade = r.grades?.grade;
    statusOf.set(
      r.id,
      computeAssignmentStatus({
        role: "student",
        status: r.status,
        closedBy: r.closed_by,
        hasGrade: grade !== undefined && grade !== null,
        hasSubmission: (r.submissions?.[0]?.count ?? 0) > 0,
        hasStudentMedia: mediaActive.has(r.id),
        dueAt: r.assignment?.due_at ?? null,
        nowMs
      }) as StudentStatusKey
    );
  }

  const groups: {
    key: StudentStatusKey;
    rows: Row[];
    accent: string;
  }[] = STUDENT_STATUSES.map((key) => ({
    key,
    rows: rows.filter((r) => statusOf.get(r.id) === key),
    accent: GROUP_ACCENT[key]
  }));

  const actionables = rows.filter((r) => {
    const k = statusOf.get(r.id);
    return k === "not_submitted" || k === "under_review";
  }).length;

  const firstName = (profile.full_name ?? "").trim().split(/\s+/).slice(0, 2).join(" ");

  return (
    <NotificationGate>
      <>
        <PageShell wide>
          <header className="mb-7 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div className="flex items-center gap-3.5">
              <div className="flex size-12 items-center justify-center rounded-2xl bg-primary/10 text-lg font-extrabold text-primary ring-1 ring-primary/10">
                {profile.full_name?.charAt(0) ?? "و"}
              </div>
              <div className="space-y-0.5">
                <p className="text-sm font-medium text-muted-foreground">صفحة الطالب</p>
                <h1 className="font-amiri text-[2rem] font-bold leading-tight sm:text-4xl">أهلًا {firstName}</h1>
                <p className="text-sm text-muted-foreground">تابع واجباتك من هنا خطوة بخطوة.</p>
              </div>
            </div>
          </header>

          <section className="relative mb-8 overflow-hidden rounded-3xl border border-primary/20 bg-primary p-5 text-primary-foreground shadow-raise sm:p-6">
            <div aria-hidden className="pointer-events-none absolute -start-10 -top-10 size-44 rounded-full bg-white/10 blur-2xl" />
            <div aria-hidden className="pointer-events-none absolute -end-10 -bottom-16 size-52 rounded-full bg-cyan/20 blur-3xl" />
            <div className="relative">
              <div className="max-w-xl">
                <p className="text-[1.35rem] font-extrabold leading-snug sm:text-2xl">
                  {actionables === 0 ? "كل واجباتك تمام. أحسنت." : `لديك ${actionables} واجب يحتاج منك متابعة`}
                </p>
                <p className="mt-1.5 text-sm text-primary-foreground/82">
                  افتح الواجب لمراجعة المطلوب وإرسال ما عليك.
                </p>
              </div>
              <div className="mt-5 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                {groups.slice(0, 4).map((g) => (
                  <a
                    key={g.key}
                    href={`#${g.key}`}
                    className="flex items-center justify-between gap-2 rounded-2xl bg-white/10 px-3.5 py-3 ring-1 ring-white/15 backdrop-blur-sm transition-all duration-200 hover:-translate-y-0.5 hover:bg-white/16 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
                  >
                    <span className="text-sm font-semibold">{STATUS_TITLES[g.key]}</span>
                    <span className="inline-flex min-w-7 items-center justify-center rounded-full bg-white px-2 py-1 text-xs font-bold text-primary shadow-sm">
                      {g.rows.length}
                    </span>
                  </a>
                ))}
              </div>
            </div>
          </section>

          {groups.map((g) =>
            g.rows.length === 0 ? null : (
              <section key={g.key} id={g.key} className="mb-7 scroll-mt-6">
                <div className="mb-3 flex items-center gap-2.5">
                  <span className={cn("size-2.5 rounded-full", g.accent.split(" ")[0])} style={{ background: "currentColor" }} />
                  <h2 className="text-[var(--text-h2)] font-bold">{STATUS_TITLES[g.key]}</h2>
                  <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-semibold text-muted-foreground">{g.rows.length}</span>
                </div>
                <div className="grid gap-3">
                  {g.rows.map((r) => (
                    <AssignmentItem key={r.id} href={`/student/assignments/${r.id}`} row={r} accent={g.accent} statusKey={g.key} />
                  ))}
                </div>
              </section>
            )
          )}

          {rows.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border bg-muted/20 p-10 text-center">
              <div className="mx-auto mb-4 flex size-14 items-center justify-center rounded-2xl bg-primary/10 text-primary ring-1 ring-primary/10">
                <Home className="size-7" />
              </div>
              <p className="text-base font-bold text-foreground">لا توجد واجبات تحتاج منك شيء الآن</p>
              <p className="mx-auto mt-1.5 max-w-sm text-sm leading-relaxed text-muted-foreground">ستظهر الواجبات هنا فور نشرها من المدرس.</p>
            </div>
          ) : null}
        </PageShell>
        <AppNav role="student" />
      </>
    </NotificationGate>
  );
}
import Link from "next/link";
import { cacheLife, cacheTag } from "next/cache";
import { Badge } from "@/components/ui/badge";
import { PageShell } from "@/components/page-shell";
import { AppNav } from "@/components/app-nav";
import { requireSession } from "@/lib/auth";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseTokenClient } from "@/lib/supabase/server";
import { Users, ChevronUp } from "lucide-react";

async function loadTeacherClasses(profileId: string, sessionToken: string) {
  "use cache";
  cacheTag(`teacher-classes:${profileId}`);
  cacheLife({ stale: 300, revalidate: 60, expire: 3600 });

  const userClient = createSupabaseTokenClient(sessionToken);
  // `classes` is RLS-scoped to the caller: a teacher only receives the classes
  // they teach, an admin receives all of them. The enrollment read is then
  // scoped by those ids through the service-role client, which avoids the
  // per-row policy check on a 474-row read.
  const admin = createSupabaseAdminClient();

  const { data: classes } = await userClient
    .from("classes")
    .select("id, name, grade_label")
    .order("name");
  const classIds = (classes ?? []).map((c) => c.id as string);

  const enrollRes = await admin
    .from("class_students")
    .select("class_id, student_id")
    .in("class_id", classIds.length ? classIds : ["00000000-0000-0000-0000-000000000000"]);

  return {
    classes: (classes ?? []) as { id: string; name: string; grade_label: string | null }[],
    enrollments: (enrollRes.data ?? []).map((e) => (e as { class_id: string }).class_id)
  };
}

export default async function TeacherClassesPage() {
  const { profile, accessToken } = await requireSession(["teacher", "admin"]);

  const data = await loadTeacherClasses(profile.id, accessToken);

  const studentCounts = new Map<string, number>();
  for (const cid of data.enrollments) {
    studentCounts.set(cid, (studentCounts.get(cid) ?? 0) + 1);
  }
  const classes = data.classes;

  return (
    <>
      <PageShell wide>
        <header className="mb-6 flex items-center justify-between gap-3">
          <div>
            <h1 className="text-[var(--text-h1)] font-extrabold">الفصول</h1>
            <p className="mt-0.5 text-sm text-muted-foreground">أختر الفصل للاطلاع على طلابه</p>
          </div>
        </header>

        <div className="grid gap-2.5">
          {(classes ?? []).map((c) => (
            <Link
              key={c.id}
              href={`/teacher/classes/${c.id}`}
              className="flex items-center justify-between gap-3 rounded-[var(--radius-lg)] border border-border/70 bg-card p-4 shadow-card transition-all hover:shadow-raise"
            >
              <div className="flex items-center gap-3">
                <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary/10">
                  <Users className="size-5 text-primary" />
                </span>
                <div>
                  <div className="text-base font-bold">فصل {c.name}</div>
                  <div className="text-xs text-muted-foreground">{c.grade_label}</div>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Badge variant="secondary">{studentCounts.get(c.id) ?? 0} طالب</Badge>
                <ChevronUp className="size-4 rotate-180 text-muted-foreground" />
              </div>
            </Link>
          ))}
          {(classes ?? []).length === 0 ? (
            <p className="rounded-xl border border-dashed border-border bg-card/50 p-8 text-center text-sm text-muted-foreground">
              لم تُربط بأي صف بعد. اطلب من الإدارة ربطك بصفوفك.
            </p>
          ) : null}
        </div>
      </PageShell>
      <AppNav role={profile.role} />
    </>
  );
}

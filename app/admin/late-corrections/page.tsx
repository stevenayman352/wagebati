import Link from "next/link";
import { AdminLayout } from "@/components/admin-layout";
import { AdminSection } from "@/components/admin-section";
import { requireSession } from "@/lib/auth";
import { groupLateCorrections, loadLateCorrections } from "@/lib/late-corrections";
import { formatAppDate } from "@/lib/dates";
import {
  AlarmClock,
  ChevronLeft,
  ClipboardList,
  Clock3,
  GraduationCap,
  Mic,
  Video
} from "lucide-react";

export const metadata = { title: "تصحيحات متأخرة" };

export default async function AdminLateCorrectionsPage() {
  const { profile, accessToken } = await requireSession(["admin"]);
  const source = await loadLateCorrections(profile.id, accessToken);
  const data = groupLateCorrections(source);

  return (
    <AdminLayout
      profile={profile}
      title="تصحيحات متأخرة"
      subtitle="كل واجب انتهى موعده وما زال بانتظار التصحيح"
    >
      <div className="space-y-5">
        <div className="grid gap-3 sm:grid-cols-3">
          <section className="rounded-2xl border border-border/70 bg-card p-5 shadow-card">
            <div className="flex items-center gap-4">
              <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-warning/15 text-warning-foreground ring-1 ring-warning/20">
                <Clock3 className="size-5" />
              </span>
              <div className="min-w-0">
                <p className="text-xs font-medium text-muted-foreground">طلاب بانتظار التصحيح</p>
                <p className="mt-1 text-3xl font-extrabold tabular-nums leading-none tracking-tight">
                  {data.pendingStudents}
                </p>
              </div>
            </div>
          </section>
          <section className="rounded-2xl border border-border/70 bg-card p-5 shadow-card">
            <div className="flex items-center gap-4">
              <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary ring-1 ring-primary/10">
                <ClipboardList className="size-5" />
              </span>
              <div className="min-w-0">
                <p className="text-xs font-medium text-muted-foreground">واجبات متأخرة</p>
                <p className="mt-1 text-3xl font-extrabold tabular-nums leading-none tracking-tight">
                  {data.assignmentCount}
                </p>
              </div>
            </div>
          </section>
          <section className="rounded-2xl border border-border/70 bg-card p-5 shadow-card">
            <div className="flex items-center gap-4">
              <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary ring-1 ring-primary/10">
                <GraduationCap className="size-5" />
              </span>
              <div className="min-w-0">
                <p className="text-xs font-medium text-muted-foreground">صفوف فيها تصحيحات</p>
                <p className="mt-1 text-3xl font-extrabold tabular-nums leading-none tracking-tight">
                  {data.classes.length}
                </p>
              </div>
            </div>
          </section>
        </div>

        <AdminSection
          icon={AlarmClock}
          title="قائمة التصحيحات"
          subtitle="اضغط على اسم الطالب لفتح محادثة الواجب وتصحيحه."
        >
          {data.classes.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border/70 bg-muted/30 px-4 py-10 text-center">
              <p className="text-sm font-semibold">لا توجد تصحيحات متأخرة الآن.</p>
              <p className="mt-1 text-xs text-muted-foreground">
                كل واجب انتهى موعده تم تصحيحه، أو لم يسلّمه أحد بعد.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {data.classes.map((classItem) => (
                <section
                  key={classItem.id}
                  className="min-w-0 overflow-hidden rounded-2xl border border-border/70 bg-background"
                >
                  <header className="flex flex-wrap items-start justify-between gap-3 border-b border-border/70 bg-muted/30 px-4 py-3.5">
                    <div className="min-w-0">
                      <h3 className="truncate text-base font-extrabold">{classItem.name}</h3>
                      {classItem.gradeLabel ? (
                        <p className="mt-0.5 text-xs text-muted-foreground">{classItem.gradeLabel}</p>
                      ) : null}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {classItem.teachers.length === 0 ? (
                        <span className="rounded-full bg-muted px-2.5 py-1 text-[0.68rem] font-semibold text-muted-foreground">
                          بدون مدرس
                        </span>
                      ) : (
                        classItem.teachers.map((teacher) => (
                          <span
                            key={teacher}
                            className="rounded-full bg-card px-2.5 py-1 text-[0.68rem] font-semibold text-muted-foreground ring-1 ring-border/70"
                          >
                            {teacher}
                          </span>
                        ))
                      )}
                    </div>
                  </header>

                  <div className="divide-y divide-border/60">
                    {classItem.assignments.map((assignment) => (
                      <div key={assignment.id} className="px-4 py-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="min-w-0">
                            <h4 className="break-words text-sm font-bold">{assignment.title}</h4>
                            <p className="mt-0.5 text-xs text-muted-foreground">
                              موعد التسليم: {formatAppDate(assignment.dueAt)}
                            </p>
                          </div>
                          <span className="rounded-full bg-warning/15 px-2.5 py-1 text-[0.68rem] font-bold text-warning-foreground">
                            {assignment.students.length} طالب
                          </span>
                        </div>

                        <ul className="mt-3 grid gap-2">
                          {assignment.students.map((student) => (
                            <li key={student.conversationId}>
                              <Link
                                href={`/teacher/conversations/${student.conversationId}`}
                                className="flex min-w-0 items-center justify-between gap-3 rounded-xl border border-border/60 bg-card px-3.5 py-2.5 transition-colors hover:bg-muted/50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                              >
                                <div className="min-w-0">
                                  <p className="truncate text-sm font-semibold">{student.name}</p>
                                  <p className="mt-0.5 text-[0.7rem] text-muted-foreground">
                                    {student.code ? `كود ${student.code}` : "بدون كود"}
                                  </p>
                                </div>
                                <div className="flex shrink-0 items-center gap-1.5">
                                  {student.video ? (
                                    <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-[0.68rem] font-semibold text-primary">
                                      <Video className="size-3.5" />
                                      فيديو
                                    </span>
                                  ) : null}
                                  {student.voice ? (
                                    <span className="inline-flex items-center gap-1 rounded-full bg-secondary px-2 py-0.5 text-[0.68rem] font-semibold text-secondary-foreground">
                                      <Mic className="size-3.5" />
                                      صوت
                                    </span>
                                  ) : null}
                                  <ChevronLeft className="size-4 text-muted-foreground" />
                                </div>
                              </Link>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>
                </section>
              ))}
            </div>
          )}
        </AdminSection>
      </div>
    </AdminLayout>
  );
}

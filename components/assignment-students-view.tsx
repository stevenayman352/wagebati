"use client";

import { useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ChevronUp, GraduationCap } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { StatusPill, statusVisual } from "@/components/status-chip";
import { UnreadConversationLink } from "@/components/unread-conversation-link";
import {
  cardStatusOf,
  STUDENT_CARD_STATUSES,
  type StudentCardStatus
} from "@/lib/homework-students";
import { isTeacherStatusKey, STATUS_LABEL, type TeacherStatusKey } from "@/lib/assignment-status";
import { cn } from "@/lib/utils";

export type AssignmentStudentRow = {
  key: string;
  href: string;
  conversationId: string | null;
  name: string;
  code: string | number;
  grade: number | null;
  statusKey: TeacherStatusKey;
};

const GROUPS: { label: string; dot: string; keys: TeacherStatusKey[] }[] = [
  { label: "بحاجة متابعة", dot: "bg-warning", keys: ["under_review", "awaiting_grading"] },
  {
    label: "لم يسلموا بعد",
    dot: "bg-muted-foreground",
    keys: ["not_submitted", "overdue_not_submitted"]
  },
  { label: "تم التقييم", dot: "bg-success", keys: ["graded", "completed"] }
];

type ActiveStatus = StudentCardStatus | "all";

function StudentRow({
  student,
  maxGrade,
  unread
}: {
  student: AssignmentStudentRow;
  maxGrade: number;
  unread: boolean;
}) {
  const { Icon, cls } = statusVisual(student.statusKey);
  return (
    <UnreadConversationLink
      href={student.href}
      conversationId={student.conversationId}
      initialUnread={unread}
      className="flex items-center gap-3.5 rounded-[var(--radius-lg)] border border-border/70 bg-card p-4 shadow-card transition-all hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-raise active:translate-y-0"
    >
      <span className={`flex size-10 shrink-0 items-center justify-center rounded-xl ${cls}`}>
        <Icon className="size-4" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="truncate text-base font-bold">{student.name}</div>
        <div className="mt-0.5 text-xs text-muted-foreground">الكود: {student.code ?? ""}</div>
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1">
        {student.grade !== null ? (
          <Badge className="bg-success/10 text-success">
            {student.grade} / {maxGrade}
          </Badge>
        ) : null}
        <StatusPill statusKey={student.statusKey} />
        <ChevronUp className="size-4 rotate-180 shrink-0 text-muted-foreground" />
      </div>
    </UnreadConversationLink>
  );
}

/**
 * Status slider + filtered student list. Filtering happens in the browser so
 * switching tabs is instant and never re-fetches the roster; the status from
 * the URL (set when the teacher tapped a dashboard card) is the initial tab.
 */
export function AssignmentStudentsView({
  students,
  maxGrade,
  initialStatus,
  initialUnreadIds
}: {
  students: AssignmentStudentRow[];
  maxGrade: number;
  initialStatus: ActiveStatus;
  initialUnreadIds: string[];
}) {
  const params = useSearchParams();
  const unreadIds = useMemo(() => new Set(initialUnreadIds), [initialUnreadIds]);
  const urlStatus = params.get("status");
  const resolved =
    urlStatus && isTeacherStatusKey(urlStatus) ? cardStatusOf(urlStatus) : initialStatus;
  const [activeStatus, setActiveStatus] = useState<ActiveStatus>(resolved);

  const counts = useMemo(() => {
    const map = new Map<StudentCardStatus, number>();
    for (const key of STUDENT_CARD_STATUSES) map.set(key, 0);
    for (const student of students) {
      const key = cardStatusOf(student.statusKey);
      map.set(key, (map.get(key) ?? 0) + 1);
    }
    return map;
  }, [students]);

  const visible = useMemo(
    () =>
      activeStatus === "all"
        ? students
        : students.filter((student) => cardStatusOf(student.statusKey) === activeStatus),
    [students, activeStatus]
  );
  const submittedCount = visible.filter(
    (student) =>
      student.statusKey !== "not_submitted" && student.statusKey !== "overdue_not_submitted"
  ).length;

  return (
    <>
      <h2 className="mb-2.5 flex items-center gap-2 font-bold">
        <GraduationCap className="size-4 text-primary" />
        الطلاب
        <span className="text-sm font-normal text-muted-foreground">
          ({visible.length}) · سلموا {submittedCount}
        </span>
      </h2>

      <div className="no-scrollbar -mx-4 mb-4 flex gap-2 overflow-x-auto px-4 pb-1 md:mx-0 md:px-0">
        {STUDENT_CARD_STATUSES.map((key) => {
          const isActive = key === activeStatus;
          return (
            <button
              key={key}
              type="button"
              onClick={() => setActiveStatus(key)}
              aria-pressed={isActive}
              className={cn(
                "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-sm font-medium transition-colors",
                isActive
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-card text-muted-foreground hover:border-primary/40 hover:text-foreground"
              )}
            >
              {STATUS_LABEL[key]}
              <span className={cn("tabular-nums", isActive ? "opacity-80" : "opacity-60")}>
                {counts.get(key) ?? 0}
              </span>
            </button>
          );
        })}
      </div>

      {activeStatus === "all" ? (
        GROUPS.map((group) => {
          const items = students.filter((student) => group.keys.includes(student.statusKey));
          if (items.length === 0) return null;
          return (
            <section key={group.label} className="mb-5">
              <div className="mb-2 flex items-center gap-2">
                <span className={`size-2 rounded-full ${group.dot}`} />
                <h3 className="font-bold">{group.label}</h3>
                <span className="text-sm text-muted-foreground">({items.length})</span>
              </div>
              <div className="grid gap-2">
                {items.map((student) => (
                  <StudentRow
                    key={student.key}
                    student={student}
                    maxGrade={maxGrade}
                    unread={Boolean(
                      student.conversationId && unreadIds.has(student.conversationId)
                    )}
                  />
                ))}
              </div>
            </section>
          );
        })
      ) : visible.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border bg-card/50 p-8 text-center text-sm text-muted-foreground">
          لا يوجد طلاب بهذه الحالة في هذا الواجب.
        </p>
      ) : (
        <div className="grid gap-2">
          {visible.map((student) => (
            <StudentRow
              key={student.key}
              student={student}
              maxGrade={maxGrade}
              unread={Boolean(student.conversationId && unreadIds.has(student.conversationId))}
            />
          ))}
        </div>
      )}

      {students.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border bg-card/50 p-8 text-center text-sm text-muted-foreground">
          لا يوجد طلاب مرتبطون بهذا الواجب بعد.
        </p>
      ) : null}
    </>
  );
}

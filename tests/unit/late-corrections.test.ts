import { describe, it, expect } from "vitest";
import {
  groupLateCorrections,
  type LateCorrectionsSource
} from "@/lib/late-corrections";

const NOW = Date.parse("2026-01-15T00:00:00Z");
const PAST = "2026-01-01T00:00:00Z";
const FUTURE = "2026-01-31T00:00:00Z";

function source(overrides: Partial<LateCorrectionsSource> = {}): LateCorrectionsSource {
  return {
    nowMs: NOW,
    classes: [{ id: "c1", name: "الصف الأول", gradeLabel: "أولى", teachers: ["أ. أحمد"] }],
    assignments: [{ id: "a1", classId: "c1", title: "واجب 1", dueAt: PAST }],
    conversations: [],
    ...overrides
  };
}

function conversation(
  overrides: Partial<LateCorrectionsSource["conversations"][number]> = {}
): LateCorrectionsSource["conversations"][number] {
  return {
    id: "conv-1",
    assignmentId: "a1",
    studentId: "s1",
    studentName: "طالب واحد",
    studentCode: "2504012",
    status: "active",
    closedBy: null,
    hasGrade: false,
    hasSubmission: false,
    hasStudentMedia: true,
    video: true,
    voice: false,
    ...overrides
  };
}

describe("groupLateCorrections", () => {
  it("includes a past-due video submission", () => {
    const result = groupLateCorrections(
      source({ conversations: [conversation({ video: true, voice: false })] })
    );

    expect(result.pendingStudents).toBe(1);
    expect(result.assignmentCount).toBe(1);
    expect(result.classes[0].assignments[0].students[0]).toMatchObject({
      conversationId: "conv-1",
      name: "طالب واحد",
      code: "2504012",
      video: true,
      voice: false
    });
  });

  it("includes a past-due voice submission", () => {
    const result = groupLateCorrections(
      source({ conversations: [conversation({ video: false, voice: true })] })
    );

    expect(result.classes[0].assignments[0].students[0]).toMatchObject({
      video: false,
      voice: true
    });
  });

  it("excludes text/image-only conversations", () => {
    const result = groupLateCorrections(
      source({
        conversations: [conversation({ hasStudentMedia: false, video: false, voice: false })]
      })
    );

    expect(result.classes).toEqual([]);
    expect(result.pendingStudents).toBe(0);
  });

  it("excludes graded conversations", () => {
    const result = groupLateCorrections(
      source({ conversations: [conversation({ hasGrade: true })] })
    );

    expect(result.classes).toEqual([]);
  });

  it("excludes a homework whose deadline has not passed", () => {
    const result = groupLateCorrections(
      source({
        assignments: [{ id: "a1", classId: "c1", title: "واجب 1", dueAt: FUTURE }],
        conversations: [conversation()]
      })
    );

    expect(result.classes).toEqual([]);
  });

  it("includes an auto-closed conversation with media", () => {
    const result = groupLateCorrections(
      source({ conversations: [conversation({ status: "closed", closedBy: null })] })
    );

    expect(result.pendingStudents).toBe(1);
  });

  it("excludes a conversation the teacher closed explicitly", () => {
    const result = groupLateCorrections(
      source({
        conversations: [conversation({ status: "closed", closedBy: "teacher-1" })]
      })
    );

    expect(result.classes).toEqual([]);
  });

  it("includes a transferred student (no enrollment filter)", () => {
    const result = groupLateCorrections(
      source({
        conversations: [conversation({ studentId: "transferred", studentName: "طالب منتقل" })]
      })
    );

    expect(result.classes[0].assignments[0].students[0].studentId).toBe("transferred");
  });

  it("deduplicates the same assignment and student", () => {
    const result = groupLateCorrections(
      source({
        conversations: [
          conversation({ id: "conv-1" }),
          conversation({ id: "conv-2", studentId: "s1" })
        ]
      })
    );

    expect(result.classes[0].assignments[0].students).toHaveLength(1);
  });

  it("groups by class and assignment and sorts classes, assignments, and students", () => {
    const result = groupLateCorrections(
      source({
        classes: [
          { id: "c2", name: "ب", gradeLabel: "", teachers: [] },
          { id: "c1", name: "أ", gradeLabel: "", teachers: [] }
        ],
        assignments: [
          { id: "a2", classId: "c1", title: "واجب 2", dueAt: "2026-01-10T00:00:00Z" },
          { id: "a1", classId: "c1", title: "واجب 1", dueAt: PAST },
          { id: "a3", classId: "c2", title: "واجب 3", dueAt: PAST }
        ],
        conversations: [
          conversation({ id: "c-a2", assignmentId: "a2", studentId: "s2", studentName: "ب" }),
          conversation({ id: "c-a1-b", assignmentId: "a1", studentId: "s3", studentName: "ب" }),
          conversation({ id: "c-a1-a", assignmentId: "a1", studentId: "s4", studentName: "أ" }),
          conversation({ id: "c-a3", assignmentId: "a3", studentId: "s5", studentName: "ج" })
        ]
      })
    );

    expect(result.classes.map((c) => c.id)).toEqual(["c1", "c2"]);
    expect(result.classes[0].assignments.map((a) => a.id)).toEqual(["a1", "a2"]);
    expect(result.classes[0].assignments[0].students.map((s) => s.name)).toEqual(["أ", "ب"]);
    expect(result.classes[1].assignments.map((a) => a.id)).toEqual(["a3"]);
    expect(result.pendingStudents).toBe(4);
    expect(result.assignmentCount).toBe(3);
  });

  it("keeps the class name and teacher list for display", () => {
    const result = groupLateCorrections(source({ conversations: [conversation()] }));

    expect(result.classes[0]).toMatchObject({
      name: "الصف الأول",
      gradeLabel: "أولى",
      teachers: ["أ. أحمد"]
    });
  });
});

import { describe, it, expect } from "vitest";
import { conversationIdsNeedingMessageScan } from "@/lib/assignment-activity";

type Row = Parameters<typeof conversationIdsNeedingMessageScan>[0][number];

function row(overrides: Partial<Row> & { id: string }): Row {
  return { ...overrides } as Row;
}

describe("conversationIdsNeedingMessageScan", () => {
  it("keeps conversations whose status still depends on a student message", () => {
    const rows = [
      row({ id: "none" }),
      row({ id: "zero-submission", submissions: [{ count: 0 }] }),
      row({ id: "null-grade", grades: { grade: null } }),
      row({ id: "no-submission-array", submissions: null })
    ];

    expect(conversationIdsNeedingMessageScan(rows)).toEqual([
      "none",
      "zero-submission",
      "null-grade",
      "no-submission-array"
    ]);
  });

  it("skips conversations that already have a grade or a submission", () => {
    const rows = [
      row({ id: "graded", grades: { grade: 12 } }),
      row({ id: "submitted", submissions: [{ count: 1 }] }),
      row({ id: "graded-and-submitted", grades: { grade: 0 }, submissions: [{ count: 2 }] })
    ];

    expect(conversationIdsNeedingMessageScan(rows)).toEqual([]);
  });

  it("preserves input order and only returns the ids that need scanning", () => {
    const rows = [
      row({ id: "a" }),
      row({ id: "graded", grades: { grade: 5 } }),
      row({ id: "b" }),
      row({ id: "submitted", submissions: [{ count: 1 }] }),
      row({ id: "c" })
    ];

    expect(conversationIdsNeedingMessageScan(rows)).toEqual(["a", "b", "c"]);
  });

  it("skips rows the caller marks ineligible", () => {
    const rows = [
      row({ id: "kept" }),
      row({ id: "dropped" }),
      row({ id: "kept-graded", grades: { grade: 3 } })
    ];

    expect(conversationIdsNeedingMessageScan(rows, (r) => r.id !== "dropped")).toEqual(["kept"]);
  });

  it("handles an empty list", () => {
    expect(conversationIdsNeedingMessageScan([])).toEqual([]);
  });

  it("documents soft-delete parity contract (query-level, not row-shape)", () => {
    // Current app behavior: fetchStudentChatActivity() selects messages with
    // sender_role='student' and does NOT filter deleted_at. conversationIdsNeedingMessageScan
    // only narrows by grade/submission presence; it cannot know whether a student message is
    // soft-deleted. Any RPC/proposal replacing this path must preserve current semantics until
    // a separate product decision explicitly changes them.
    const rows = [row({ id: "needs-scan" }), row({ id: "graded", grades: { grade: 1 } })];
    expect(conversationIdsNeedingMessageScan(rows)).toEqual(["needs-scan"]);
  });
});

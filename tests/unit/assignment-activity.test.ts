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

  it("handles an empty list", () => {
    expect(conversationIdsNeedingMessageScan([])).toEqual([]);
  });
});

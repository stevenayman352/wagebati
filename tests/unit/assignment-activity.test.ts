import { describe, it, expect } from "vitest";
import {
  conversationIdsNeedingMediaScan,
  fetchStudentMediaSubmissions
} from "@/lib/assignment-activity";

type Row = Parameters<typeof conversationIdsNeedingMediaScan>[0][number];

function row(overrides: Partial<Row> & { id: string }): Row {
  return { ...overrides } as Row;
}

describe("conversationIdsNeedingMediaScan", () => {
  it("keeps conversations whose status still depends on student media", () => {
    const rows = [
      row({ id: "none" }),
      row({ id: "zero-submission", submissions: [{ count: 0 }] }),
      row({ id: "null-grade", grades: { grade: null } }),
      row({ id: "no-submission-array", submissions: null })
    ];

    expect(conversationIdsNeedingMediaScan(rows)).toEqual([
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

    expect(conversationIdsNeedingMediaScan(rows)).toEqual([]);
  });

  it("preserves input order and only returns the ids that need scanning", () => {
    const rows = [
      row({ id: "a" }),
      row({ id: "graded", grades: { grade: 5 } }),
      row({ id: "b" }),
      row({ id: "submitted", submissions: [{ count: 1 }] }),
      row({ id: "c" })
    ];

    expect(conversationIdsNeedingMediaScan(rows)).toEqual(["a", "b", "c"]);
  });

  it("skips rows the caller marks ineligible", () => {
    const rows = [
      row({ id: "kept" }),
      row({ id: "dropped" }),
      row({ id: "kept-graded", grades: { grade: 3 } })
    ];

    expect(conversationIdsNeedingMediaScan(rows, (r) => r.id !== "dropped")).toEqual(["kept"]);
  });

  it("handles an empty list", () => {
    expect(conversationIdsNeedingMediaScan([])).toEqual([]);
  });

  it("only narrows by grade/submission presence, not by row shape", () => {
    // The media query itself filters kind/deleted/storage; this helper only
    // decides which conversations are worth reading.
    const rows = [row({ id: "needs-scan" }), row({ id: "graded", grades: { grade: 1 } })];
    expect(conversationIdsNeedingMediaScan(rows)).toEqual(["needs-scan"]);
  });
});

type MediaRow = {
  id: string;
  conversation_id: string;
  sender_role: string;
  kind: string;
  storage_path: string | null;
  deleted_at: string | null;
  deleted_from_storage_at: string | null;
};

/**
 * Minimal chainable stand-in for the sub-set of postgrest-js this loader uses:
 * select -> eq -> in -> not -> is -> is -> in -> order -> range, awaited. The
 * filters are applied when the chain resolves, so the test exercises the real
 * query shape instead of a hand-rolled result.
 */
function fakeClient(rows: MediaRow[]) {
  let lastKind: string[] | null = null;

  class Builder {
    private filters: ((r: MediaRow) => boolean)[] = [];

    select() {
      return this;
    }
    eq(column: keyof MediaRow, value: unknown) {
      this.filters.push((r) => r[column] === value);
      return this;
    }
    in(column: keyof MediaRow, values: unknown[]) {
      if (column === "kind") lastKind = values as string[];
      this.filters.push((r) => values.includes(r[column]));
      return this;
    }
    not(column: keyof MediaRow, operator: string, value: unknown) {
      if (operator === "is" && value === null) {
        this.filters.push((r) => r[column] !== null);
      }
      return this;
    }
    is(column: keyof MediaRow, value: unknown) {
      this.filters.push((r) => r[column] === value);
      return this;
    }
    order() {
      return this;
    }
    range() {
      return this;
    }
    then(resolve: (value: { data: MediaRow[]; error: null; count: number }) => unknown) {
      const data = rows
        .filter((r) => this.filters.every((f) => f(r)))
        .filter((r) => (lastKind ? lastKind.includes(r.kind) : true));
      return Promise.resolve(resolve({ data, error: null, count: data.length }));
    }
  }

  return { from: () => new Builder() } as never;
}

function media(overrides: Partial<MediaRow> & { id: string; conversation_id: string }): MediaRow {
  return {
    sender_role: "student",
    kind: "video",
    storage_path: `message-media/${overrides.conversation_id}/${overrides.id}.mp4`,
    deleted_at: null,
    deleted_from_storage_at: null,
    ...overrides
  };
}

describe("fetchStudentMediaSubmissions", () => {
  it("counts student video and voice messages", async () => {
    const client = fakeClient([
      media({ id: "v1", conversation_id: "c1" }),
      media({ id: "a1", conversation_id: "c1", kind: "voice", storage_path: "x/a1.mp3" }),
      media({ id: "v2", conversation_id: "c2" })
    ]);

    const result = await fetchStudentMediaSubmissions(client, ["c1", "c2"]);

    expect(result.get("c1")).toEqual({ video: true, voice: true });
    expect(result.get("c2")).toEqual({ video: true, voice: false });
  });

  it("ignores text and image messages", async () => {
    const client = fakeClient([
      media({ id: "t1", conversation_id: "c1", kind: "text", storage_path: null }),
      media({ id: "i1", conversation_id: "c1", kind: "image", storage_path: "x/i1.jpg" })
    ]);

    const result = await fetchStudentMediaSubmissions(client, ["c1"]);

    expect(result.size).toBe(0);
  });

  it("ignores teacher media, soft-deleted rows, and files removed from storage", async () => {
    const client = fakeClient([
      media({ id: "teacher", conversation_id: "c1", sender_role: "teacher" }),
      media({ id: "soft", conversation_id: "c1", deleted_at: "2026-01-02T00:00:00Z" }),
      media({ id: "gone", conversation_id: "c1", deleted_from_storage_at: "2026-01-02T00:00:00Z" }),
      media({ id: "no-path", conversation_id: "c1", storage_path: null })
    ]);

    const result = await fetchStudentMediaSubmissions(client, ["c1"]);

    expect(result.size).toBe(0);
  });

  it("returns an empty map without querying when there are no ids", async () => {
    const client = fakeClient([media({ id: "v1", conversation_id: "c1" })]);
    expect(await fetchStudentMediaSubmissions(client, [])).toEqual(new Map());
  });
});

import { describe, expect, it } from "vitest";
import {
  UNDO_WINDOW_MS,
  canUndoLog,
  isUndoExpired,
  undoWindowLabel
} from "@/lib/activity-log";

const now = Date.parse("2026-11-23T12:00:00.000Z");

function log(overrides: Partial<Parameters<typeof canUndoLog>[0]> = {}) {
  return {
    action: "account.delete",
    undoable: true,
    undone_at: null,
    created_at: new Date(now - 60_000).toISOString(),
    ...overrides
  };
}

describe("isUndoExpired", () => {
  it("is false inside the 7-day window", () => {
    expect(isUndoExpired(new Date(now - UNDO_WINDOW_MS + 1000), now)).toBe(false);
  });

  it("is true exactly after the window", () => {
    expect(isUndoExpired(new Date(now - UNDO_WINDOW_MS - 1000), now)).toBe(true);
  });

  it("treats invalid dates as expired", () => {
    expect(isUndoExpired("not-a-date", now)).toBe(true);
  });
});

describe("canUndoLog", () => {
  it("allows undoable, not undone, fresh logs", () => {
    expect(canUndoLog(log(), now)).toBe(true);
  });

  it("rejects non-undoable logs", () => {
    expect(canUndoLog(log({ undoable: false }), now)).toBe(false);
  });

  it("rejects already undone logs", () => {
    expect(canUndoLog(log({ undone_at: new Date(now).toISOString() }), now)).toBe(false);
  });

  it("rejects expired logs", () => {
    expect(
      canUndoLog(log({ created_at: new Date(now - UNDO_WINDOW_MS - 1).toISOString() }), now)
    ).toBe(false);
  });
});

describe("undoWindowLabel", () => {
  it("reports remaining days", () => {
    expect(undoWindowLabel(new Date(now - 24 * 60 * 60 * 1000).toISOString(), now)).toContain("6");
  });

  it("reports expiry", () => {
    expect(undoWindowLabel(new Date(now - UNDO_WINDOW_MS - 1).toISOString(), now)).toBe(
      "انتهت مهلة التراجع"
    );
  });
});

import { fetchAllInChunks } from "@/lib/supabase/fetch-all";
import type { SupabaseClient } from "@supabase/supabase-js";

type ConversationActivityFlags = {
  grades?: { grade: number | null } | null;
  submissions?: { count: number }[] | null;
};

/** Which submission kinds a conversation contains. */
export type StudentMediaSubmission = {
  video: boolean;
  voice: boolean;
};

/**
 * The conversations whose student media can actually change the status.
 *
 * A grade or a submission already makes a conversation "active", so
 * `hasStudentMedia` is irrelevant for it and reading its messages is pure
 * cost. The dashboard and statistics loaders used to scan every message of
 * every conversation; this narrows the read to the rows that still depend on
 * it, without changing any status.
 *
 * `isEligible` lets a caller exclude rows that cannot affect the result at all
 * (for example, a conversation whose class the student has left), so their
 * messages are not read either.
 */
export function conversationIdsNeedingMediaScan<T extends { id: string } & ConversationActivityFlags>(
  rows: readonly T[],
  isEligible?: (row: T) => boolean
): string[] {
  const ids: string[] = [];
  for (const row of rows) {
    if (isEligible && !isEligible(row)) continue;
    const hasGrade = row.grades?.grade !== undefined && row.grades?.grade !== null;
    const hasSubmission = (row.submissions?.[0]?.count ?? 0) > 0;
    if (!hasGrade && !hasSubmission) ids.push(row.id);
  }
  return ids;
}

/**
 * The submission kinds present in each conversation.
 *
 * Only a student video or voice message is a homework submission; a text or
 * image message is conversation and must not turn a homework into
 * under_review / awaiting_grading. Rows whose file was removed from storage
 * (`deleted_from_storage_at`) or whose message was soft-deleted are skipped,
 * because there is nothing left to grade.
 */
export async function fetchStudentMediaSubmissions(
  supabase: SupabaseClient,
  conversationIds: string[]
): Promise<Map<string, StudentMediaSubmission>> {
  if (conversationIds.length === 0) return new Map();
  // Chunked AND paged: the id filter is a URL so it cannot hold thousands of
  // UUIDs (1086 of them answered 400 Bad Request), and the rows themselves grow
  // past the PostgREST per-request max-rows (1000 here) which drops the tail
  // silently with a HTTP 200.
  // The first page of every chunk asks for the exact count so the rest of the
  // chunk's pages can be fetched in parallel instead of one after another.
  const rows = await fetchAllInChunks<{ conversation_id: string; kind: string }>(conversationIds, (chunk, range) =>
    supabase
      .from("messages")
      .select("conversation_id, kind", { count: range.from === 0 ? "exact" : undefined })
      .eq("sender_role", "student")
      .in("kind", ["video", "voice"])
      .not("storage_path", "is", null)
      .is("deleted_from_storage_at", null)
      .is("deleted_at", null)
      .in("conversation_id", chunk)
      .order("id")
      .range(range.from, range.to)
  );

  const result = new Map<string, StudentMediaSubmission>();
  for (const row of rows) {
    const current = result.get(row.conversation_id) ?? { video: false, voice: false };
    if (row.kind === "video") current.video = true;
    else if (row.kind === "voice") current.voice = true;
    result.set(row.conversation_id, current);
  }
  return result;
}

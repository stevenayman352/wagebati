import { fetchAllInChunks } from "@/lib/supabase/fetch-all";
import type { SupabaseClient } from "@supabase/supabase-js";

type ConversationActivityFlags = {
  grades?: { grade: number | null } | null;
  submissions?: { count: number }[] | null;
};

/**
 * The conversations whose student message can actually change the status.
 *
 * A grade or a submission already makes a conversation "active", so
 * `hasStudentMessage` is irrelevant for it and reading its messages is pure
 * cost. The dashboard and statistics loaders used to scan every message of
 * every conversation; this narrows the read to the rows that still depend on
 * it, without changing any status.
 *
 * `isEligible` lets a caller exclude rows that cannot affect the result at all
 * (for example, a conversation whose class the student has left), so their
 * messages are not read either.
 */
export function conversationIdsNeedingMessageScan<T extends { id: string } & ConversationActivityFlags>(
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

export async function fetchStudentChatActivity(
  supabase: SupabaseClient,
  conversationIds: string[]
): Promise<Set<string>> {
  if (conversationIds.length === 0) return new Set();
  // Chunked AND paged: the id filter is a URL so it cannot hold thousands of
  // UUIDs (1086 of them answered 400 Bad Request), and the rows themselves grow
  // past the PostgREST per-request max-rows (1000 here) which drops the tail
  // silently with a HTTP 200.
  // The first page of every chunk asks for the exact count so the rest of the
  // chunk's pages can be fetched in parallel instead of one after another.
  const rows = await fetchAllInChunks<{ conversation_id: string }>(conversationIds, (chunk, range) =>
    supabase
      .from("messages")
      .select("conversation_id", { count: range.from === 0 ? "exact" : undefined })
      .eq("sender_role", "student")
      .in("conversation_id", chunk)
      .order("id")
      .range(range.from, range.to)
  );
  return new Set(rows.map((r) => r.conversation_id as string));
}

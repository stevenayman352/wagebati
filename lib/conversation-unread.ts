import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * A conversation row keeps `last_read_at`, so "not read yet" is normally
 * `last_read_at < newest message`. A *manual* mark-as-unread has no message to
 * point at, so it writes the Unix epoch: every possible message is newer than
 * it. Opening the conversation later overwrites this with `now()`.
 */
export const MANUAL_UNREAD_SENTINEL = new Date(0).toISOString();

export function isManuallyUnread(lastReadAt: string | null | undefined): boolean {
  if (!lastReadAt) return false;
  return new Date(lastReadAt).getTime() <= 0;
}

/**
 * Which of these conversations the signed-in user has manually marked unread.
 * One indexed read; the rows are RLS-scoped to the caller.
 */
export async function manualUnreadConversationIds(
  client: SupabaseClient,
  userId: string,
  conversationIds: string[]
): Promise<Set<string>> {
  const ids = [...new Set(conversationIds.filter(Boolean))];
  if (ids.length === 0) return new Set();

  const { data, error } = await client
    .from("conversation_reads")
    .select("conversation_id, last_read_at")
    .eq("user_id", userId)
    .in("conversation_id", ids);
  if (error) {
    console.error("[conversations] manual unread state failed:", error.message);
    return new Set();
  }

  const unread = new Set<string>();
  for (const row of (data ?? []) as { conversation_id: string; last_read_at: string }[]) {
    if (isManuallyUnread(row.last_read_at)) unread.add(row.conversation_id);
  }
  return unread;
}

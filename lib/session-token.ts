/**
 * Helpers for the caller's access token.
 *
 * The token is a JWT whose `sub` claim is the Supabase Auth user id. Decoding
 * it locally is only ever used to START a read earlier than it would
 * otherwise run — the read itself stays scoped by row level security to the
 * token owner, so a wrong (or undecodable) subject can only ever produce zero
 * rows, never another user's data.
 */

/**
 * The `sub` claim of an access token, or `null` when the token cannot be
 * decoded (an opaque token, a malformed value, …).
 */
export function subjectFromAccessToken(accessToken: string): string | null {
  const parts = accessToken.split(".");
  if (parts.length < 2 || !parts[1]) return null;
  try {
    const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")) as {
      sub?: unknown;
    };
    return typeof payload.sub === "string" && payload.sub.length > 0 ? payload.sub : null;
  } catch {
    return null;
  }
}

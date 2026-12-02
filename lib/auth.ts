import { redirect } from "next/navigation";
import { cacheLife, cacheTag } from "next/cache";
import { createSupabaseServerClient, createSupabaseTokenClient } from "@/lib/supabase/server";
import { hasSupabaseConfig } from "@/lib/supabase/config";
import { subjectFromAccessToken } from "@/lib/session-token";
import type { AppRole, Profile } from "@/lib/types";

/**
 * Pure authorization & routing helpers (no I/O), kept framework-free so the
 * role-gating and password-change rules can be unit-tested in isolation.
 */

export function isRoleAllowed(profile: Pick<Profile, "role" | "must_change_password" | "is_active">, roles: AppRole[]) {
  if (!profile || profile.is_active === false) return false;
  if (profile.must_change_password) return false;
  return roles.includes(profile.role);
}

export function mustChangePassword(profile: Pick<Profile, "must_change_password" | "is_active"> | null) {
  return Boolean(profile && profile.is_active !== false && profile.must_change_password);
}

export function dashboardPath(role: AppRole) {
  if (role === "admin") return "/admin";
  if (role === "teacher") return "/teacher";
  return "/student";
}

export type AuthenticatedSession = {
  profile: Profile;
  accessToken: string;
};

const PROFILE_COLUMNS =
  "id, role, full_name, email, code, is_active, must_change_password, last_login_at, deleted_at";

/**
 * The cookie-bound session, read locally.
 *
 * `getSession()` decodes the session cookie in memory; it only calls Supabase
 * Auth to refresh when the access token is inside its expiry margin (the same
 * refresh the proxy performs). Reading the session returns the user id too, so
 * no `getUser()` round trip is needed here.
 */
async function readSession(): Promise<{ accessToken: string; userId: string } | null> {
  if (!hasSupabaseConfig()) {
    return null;
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.getSession();
  const accessToken = data.session?.access_token;
  if (error || !accessToken) {
    return null;
  }

  // The subject is read from the JWT payload rather than `session.user`, which
  // Supabase deliberately wraps in a warning proxy on the server: that object is
  // whatever the cookie held and has not been authenticated. The id is only used
  // to address the profile read, and that read is RLS-scoped to the same token,
  // so a wrong or forged subject can only return zero rows. When the payload
  // cannot be decoded, fall back to a verified `getUser()`.
  const subject = subjectFromAccessToken(accessToken);
  if (subject) {
    return { accessToken, userId: subject };
  }

  const {
    data: { user }
  } = await supabase.auth.getUser(accessToken);
  if (!user) {
    return null;
  }

  return { accessToken, userId: user.id };
}

/**
 * The signed-in user's access token, taken from the session cookie.
 */
export async function getSessionAccessToken(): Promise<string | null> {
  const session = await readSession();
  return session?.accessToken ?? null;
}

/**
 * The signed-in profile, cached on the server per session.
 *
 * The scope is keyed by the session token and the user id, so an entry can
 * never be shared between users. The read itself is row-level-security scoped
 * to that same token, which is what makes the session the authority: a forged
 * or expired token can only ever return zero rows.
 *
 * This used to be `"use cache: private"` plus a `getUser()` call. A private
 * scope runs on every server render and `getUser()` is always a network round
 * trip, so every page render - and every prefetch - paid roughly one Supabase
 * Auth request before any page data was fetched. That was the fixed cost that
 * made moving between pages feel slow.
 */
async function readProfile(userId: string, accessToken: string): Promise<Profile | null> {
  "use cache";
  cacheTag(`profile:${userId}`);
  cacheLife({ stale: 300, revalidate: 60, expire: 3600 });

  if (!hasSupabaseConfig()) {
    return null;
  }

  const { data, error } = await createSupabaseTokenClient(accessToken)
    .from("profiles")
    .select(PROFILE_COLUMNS)
    .eq("id", userId)
    .single();

  if (error || !data || !data.is_active || (data as { deleted_at?: string | null }).deleted_at) {
    return null;
  }

  return data as Profile;
}

/**
 * The signed-in user and the access token their row level security policies
 * are evaluated against.
 *
 * A `use cache` scope cannot read `cookies()`, so a cached loader needs the
 * token handed to it as an argument. Reading it once here keeps that to a
 * single session read per render.
 */
export async function getCurrentSession(): Promise<AuthenticatedSession | null> {
  const session = await readSession();
  if (!session) return null;

  const profile = await readProfile(session.userId, session.accessToken);
  if (!profile) return null;

  return { profile, accessToken: session.accessToken };
}

export async function getCurrentProfile() {
  const session = await getCurrentSession();
  return session?.profile ?? null;
}

export async function requireRole(roles: AppRole[]) {
  const session = await getCurrentSession();
  if (!session) redirect("/login");
  const { profile } = session;
  if (mustChangePassword(profile)) redirect("/change-password?first=1");
  if (!isRoleAllowed(profile, roles)) redirect("/");
  return profile;
}

/**
 * `requireRole` plus the caller's access token, for pages whose data loaders
 * live in a server-side cache scope and therefore cannot read the cookie.
 */
export async function requireSession(roles: AppRole[]): Promise<AuthenticatedSession> {
  const session = await getCurrentSession();
  if (!session) redirect("/login");
  const { profile } = session;
  if (mustChangePassword(profile)) redirect("/change-password?first=1");
  if (!isRoleAllowed(profile, roles)) redirect("/");
  return session;
}

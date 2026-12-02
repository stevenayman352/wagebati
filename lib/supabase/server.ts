import { cookies } from "next/headers";
import { createClient } from "@supabase/supabase-js";
import { createServerClient } from "@supabase/ssr";
import { requireSupabaseConfig } from "@/lib/supabase/config";

export async function createSupabaseServerClient() {
  requireSupabaseConfig();
  const cookieStore = await cookies();

  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet: { name: string; value: string; options: Record<string, unknown> }[]) {
          try {
            cookiesToSet.forEach(({ name, value, options }) => {
              cookieStore.set(name, value, options);
            });
          } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            const isCookieWriteError =
              message.includes("Cookies can only be modified in a Server Action or Route Handler");
            if (!isCookieWriteError) {
              throw error;
            }
          }
        }
      }
    }
  );
}

/**
 * A cookie-free Supabase client bound to one user's access token.
 *
 * `createSupabaseServerClient()` reads `cookies()`, and a `use cache` scope is
 * not allowed to touch request APIs — so a cached loader cannot use it. Handing
 * the loader the caller's own access token instead keeps every row level
 * security policy in force: `auth.uid()` still resolves to the signed-in user,
 * so `is_teacher_for_class`, `can_access_conversation` and friends behave
 * exactly as they do for the cookie-bound client. The only difference is that
 * the client no longer carries the session cookies, because the caller already
 * holds the token it needs.
 */
export function createSupabaseTokenClient(accessToken: string) {
  requireSupabaseConfig();

  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      global: { headers: { Authorization: `Bearer ${accessToken}` } },
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
    }
  );
}

import { NextResponse, after, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { ensureOverdueConversationsClosed } from "@/lib/close-overdue";
import { CURRENT_PAGE_COOKIE, shouldRedirectToLogin } from "@/lib/navigation-guard";

const OVERDUE_CHECK_INTERVAL_MS = 60_000;
let lastOverdueCheck = 0;

export async function proxy(request: NextRequest) {
  const hasAuthCookie = request.cookies.getAll().some((c) => c.name.startsWith("sb-"));

  // App pages are reached from inside the UI only. A fresh browser navigation
  // (typed/pasted URL, bookmark, external link) with no session is sent to
  // /login; when a session cookie exists we let the request through so deep
  // links (e.g. notifications) and in-app opens reach the page, which still
  // enforces auth via requireRole()/getCurrentProfile(). Router navigations,
  // Server Actions and same-page reloads are left alone. See
  // lib/navigation-guard.ts for the exact rules.
  if (
    !hasAuthCookie &&
    shouldRedirectToLogin({
      method: request.method,
      pathname: request.nextUrl.pathname,
      headers: request.headers,
      currentPage: request.cookies.get(CURRENT_PAGE_COOKIE)?.value ?? null,
      origin: request.nextUrl.origin
    })
  ) {
    return NextResponse.redirect(new URL("/login", request.url));
  }

  // A prefetch is a speculative request for a route the router only *might*
  // navigate to. The pages guard themselves with requireRole()/getCurrentProfile(),
  // which authenticate independently of this proxy, so spending an auth
  // round-trip per prefetch buys nothing — and with `partialPrefetching` on,
  // a page carrying a couple of dozen links produces a couple of dozen
  // prefetches, each of which was a function invocation plus a network call.
  // The real navigation still passes through here and refreshes the session.
  // Next sets `next-router-prefetch` on full prefetches and
  // `next-router-segment-prefetch` on segment prefetches, so either header
  // being present means "speculative".
  const isPrefetch =
    request.headers.get("next-router-prefetch") !== null ||
    request.headers.get("next-router-segment-prefetch") !== null ||
    request.headers.get("purpose") === "prefetch";

  // Anonymous requests have no session to refresh and never reach the overdue
  // sweep below, and a prefetch must not refresh either. Both are plain
  // pass-throughs, so return before constructing a Supabase client (and its
  // cookie adapters) — that work was previously paid on every such request.
  if (!hasAuthCookie || isPrefetch) {
    return NextResponse.next({ request });
  }

  const supabaseResponse = NextResponse.next({ request });
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!url || !key) {
    return supabaseResponse;
  }

  const supabase = createServerClient(
    url,
    key,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet: { name: string; value: string; options: Record<string, unknown> }[]) {
          cookiesToSet.forEach(({ name, value, options }) => {
            request.cookies.set(name, value);
            supabaseResponse.cookies.set(name, value, options);
          });
        }
      }
    }
  );

  // Refresh-only. `getSession()` resolves the stored session locally and only
  // calls the Auth API when the access token is actually within its expiry
  // margin, in which case it refreshes and writes the rotated cookies through
  // `setAll` above — so session lifetime is preserved. `getUser()` used to be
  // called here, which unconditionally issued a `GET /auth/v1/user` round trip
  // on every authenticated navigation even though the result was discarded.
  //
  // Authorization is unaffected: this proxy has never gated access on the
  // result (it never redirects or blocks) and never will. The authoritative
  // identity/role check stays in `getCurrentProfile()` (the profile read is
  // RLS-scoped to the session token), which runs inside every protected page,
  // Server Action and API route.
  const { error: sessionError } = await supabase.auth.getSession();
  if (sessionError) {
    // The refresh token is dead (expired, revoked, or already rotated by
    // another tab). `getSession()` has already dropped the in-memory session,
    // but a server component cannot persist that removal because it cannot
    // write cookies. Clear the stale `sb-*` cookies here, where writing is
    // allowed, so the browser stops replaying a token that can never work.
    for (const cookie of request.cookies.getAll()) {
      if (!cookie.name.startsWith("sb-")) continue;
      request.cookies.delete(cookie.name);
      supabaseResponse.cookies.delete(cookie.name);
    }
  }

  // Close any conversations whose assignment deadline has passed. Runs after
  // the response is sent so it never blocks the request, and is throttled so
  // a burst of requests only triggers one check per instance per minute.
  const now = Date.now();
  if (now - lastOverdueCheck >= OVERDUE_CHECK_INTERVAL_MS) {
    lastOverdueCheck = now;
    after(() => ensureOverdueConversationsClosed().catch(() => {}));
  }
  return supabaseResponse;
}

export const config = {
  // Public static assets never need a session refresh or the overdue sweep, so
  // they are excluded from the proxy entirely instead of paying a function
  // invocation for every icon, font, wasm binary or client chunk requested.
  // This is the negative-match pattern the Next.js Proxy docs recommend.
  //
  // This does not weaken protection: the proxy has never blocked a request
  // based on auth (it only propagates refreshed cookies), these are public
  // files served from /public, and every protected page still guards itself
  // with requireRole()/getCurrentProfile(). Route params in this app are UUIDs
  // (and guest support links carry the token in the query string, not the
  // path), so no legitimate path ends in one of these extensions.
  matcher: [
    "/((?!_next/static|_next/image|.*\\.(?:png|jpe?g|gif|svg|webp|avif|ico|css|js|mjs|map|json|wasm|ttf|otf|woff2?|eot|mp3|mp4|webm|wav|pdf|pptx?|txt|xml|webmanifest|html)$).*)"
  ]
};

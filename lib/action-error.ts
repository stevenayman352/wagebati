import "server-only";

type ActionErrorOptions = {
  scope: string;
  fallback: string;
  error: unknown;
};

/**
 * Logs the real error server-side and returns a safe Arabic message for the UI.
 * Never pass raw Supabase/storage/database error messages to clients.
 */
export function sanitizeActionError({ scope, fallback, error }: ActionErrorOptions): string {
  console.error(`[action:${scope}]`, error);
  return fallback;
}

export function sanitizeActionErrorMessage(scope: string, error: unknown, fallback: string): string {
  return sanitizeActionError({ scope, fallback, error });
}

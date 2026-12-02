export type SavedPushSubscription = {
  endpoint: string;
  vapidKey: string | null;
};

export type PushBootstrap = {
  /** Current VAPID public key from settings, or null when push is not configured. */
  vapidKey: string | null;
  /** Subscriptions saved server-side for this user (one per device). */
  subscriptions: SavedPushSubscription[];
};

/**
 * True when the browser's current subscription is already stored server-side
 * and was created with the current VAPID key, so no server round trip is needed.
 */
export function isPushSubscriptionCurrent(
  bootstrap: PushBootstrap | null | undefined,
  existingEndpoint: string | null
): boolean {
  if (!bootstrap?.vapidKey || !existingEndpoint) return false;
  const saved = bootstrap.subscriptions.find((sub) => sub.endpoint === existingEndpoint);
  return saved !== undefined && saved.vapidKey === bootstrap.vapidKey;
}

"use server";

import { randomBytes } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { getCurrentProfile } from "@/lib/auth";
import { sanitizeActionErrorMessage } from "@/lib/action-error";
import type { PushBootstrap, SavedPushSubscription } from "@/lib/push-subscription";
import type { ActionState } from "@/lib/types";

type PushServiceClient = ReturnType<typeof service>;

function service() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false }
  });
}

function isValidVapidPublicKey(key: string | null | undefined): boolean {
  if (!key || typeof key !== "string" || key.length < 40) return false;
  try {
    const padded = key.replace(/-/g, "+").replace(/_/g, "/");
    const bytes = Buffer.from(padded, "base64");
    return bytes.length === 65 && bytes[0] === 4;
  } catch {
    return false;
  }
}

async function ensurePushConfig(sb: PushServiceClient = service()): Promise<{ vapidPublicKey: string }> {
  const { data: cfg } = await sb
    .from("settings")
    .select("vapid_public_key, vapid_private_key, push_webhook_secret, push_webhook_url")
    .eq("id", 1)
    .maybeSingle();

  const patch: {
    vapid_public_key?: string;
    vapid_private_key?: string;
    push_webhook_secret?: string;
    updated_at: string;
  } = { updated_at: new Date().toISOString() };

  // push_webhook_url is set once in the database and is authoritative — it is
  // never re-derived from env vars here, so a stray PUSH_WEBHOOK_URL/NEXT_PUBLIC_APP_URL
  // can no longer overwrite the correct URL that the DB trigger posts to.

  if (!isValidVapidPublicKey(cfg?.vapid_public_key) || !cfg?.vapid_private_key) {
    // Loaded lazily so the (heavy) web-push module stays out of the dashboard
    // route bundle; it is only needed when keys actually have to be generated.
    const { default: webpush } = await import("web-push");
    const keys = webpush.generateVAPIDKeys();
    patch.vapid_public_key = keys.publicKey;
    patch.vapid_private_key = keys.privateKey;
  }
  if (!cfg?.push_webhook_secret) patch.push_webhook_secret = randomBytes(32).toString("hex");
  if (patch.vapid_public_key || patch.push_webhook_secret) {
    const { error } = await sb.from("settings").update(patch).eq("id", 1);
    if (error) {
      console.error("[push:ensurePushConfig]", error);
      throw new Error("تعذر إعداد إشعارات الدفع.");
    }
  }
  return { vapidPublicKey: patch.vapid_public_key ?? cfg?.vapid_public_key ?? "" };
}

async function readSubscriptions(
  sb: PushServiceClient,
  userId: string
): Promise<SavedPushSubscription[]> {
  const { data } = await sb
    .from("push_subscriptions")
    .select("endpoint, vapid_key")
    .eq("user_id", userId);
  return (data ?? []).map((row) => ({
    endpoint: row.endpoint as string,
    vapidKey: (row.vapid_key as string | null) ?? null
  }));
}

/**
 * One round trip that returns everything the client needs to decide whether its
 * existing push subscription is already saved. This replaces the two separate
 * `getVapidPublicKeyAction` + `getMyPushSubscriptionAction` calls that ran on
 * every dashboard mount.
 */
export async function getPushBootstrapAction(): Promise<PushBootstrap & { ok: boolean }> {
  const profile = await getCurrentProfile();
  if (!profile) return { ok: false, vapidKey: null, subscriptions: [] };

  const sb = service();
  const [config, subscriptions] = await Promise.all([
    ensurePushConfig(sb),
    readSubscriptions(sb, profile.id)
  ]);

  return { ok: true, vapidKey: config.vapidPublicKey || null, subscriptions };
}

export async function getVapidPublicKeyAction(): Promise<string> {
  const profile = await getCurrentProfile();
  if (!profile) return "";
  const config = await ensurePushConfig();
  return config.vapidPublicKey;
}

export async function savePushSubscriptionAction(formData: FormData): Promise<ActionState> {
  const profile = await getCurrentProfile();
  if (!profile) return { ok: false, message: "غير مصرح." };

  const endpoint = formData.get("endpoint");
  const p256dh = formData.get("p256dh");
  const auth = formData.get("auth");
  const vapidKey = formData.get("vapidKey");
  if (typeof endpoint !== "string" || !endpoint.startsWith("https://")) return { ok: false, message: "اشتراك غير صالح." };
  if (typeof p256dh !== "string" || p256dh.length < 16) return { ok: false, message: "مفتاح غير صالح." };
  if (typeof auth !== "string" || auth.length < 8) return { ok: false, message: "رمز غير صالح." };

  const sb = service();
  const { data: existing } = await sb
    .from("push_subscriptions")
    .select("user_id")
    .eq("endpoint", endpoint)
    .maybeSingle();
  if (existing && existing.user_id !== profile.id) {
    return { ok: false, message: "اشتراك غير صالح." };
  }
  await sb.from("push_subscriptions").delete().eq("endpoint", endpoint).eq("user_id", profile.id);
  const { error } = await sb.from("push_subscriptions").insert({
    user_id: profile.id,
    endpoint,
    p256dh,
    auth,
    vapid_key: typeof vapidKey === "string" && vapidKey.length > 0 ? vapidKey : null
  });
  if (error) return { ok: false, message: sanitizeActionErrorMessage("push.saveSubscription", error, "تعذر حفظ اشتراك الإشعارات.") };
  return { ok: true, message: "" };
}

export async function getMyPushSubscriptionAction(): Promise<{ ok: boolean; endpoint?: string; vapidKey?: string }> {
  const profile = await getCurrentProfile();
  if (!profile) return { ok: false };
  const sb = service();
  const { data } = await sb
    .from("push_subscriptions")
    .select("endpoint, vapid_key")
    .eq("user_id", profile.id)
    .maybeSingle();
  return { ok: true, endpoint: data?.endpoint, vapidKey: data?.vapid_key ?? undefined };
}

export async function deletePushSubscriptionAction(formData: FormData): Promise<ActionState> {
  const profile = await getCurrentProfile();
  if (!profile) return { ok: false, message: "غير مصرح." };

  const sb = service();
  const endpoint = formData.get("endpoint");
  if (typeof endpoint === "string" && endpoint) {
    await sb.from("push_subscriptions").delete().eq("endpoint", endpoint).eq("user_id", profile.id);
  } else {
    await sb.from("push_subscriptions").delete().eq("user_id", profile.id);
  }
  return { ok: true, message: "" };
}
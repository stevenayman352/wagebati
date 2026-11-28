"use server";

import { randomBytes } from "node:crypto";
import webpush from "web-push";
import { createClient } from "@supabase/supabase-js";
import { getCurrentProfile } from "@/lib/auth";
import { sanitizeActionErrorMessage } from "@/lib/action-error";
import type { ActionState } from "@/lib/types";

function service() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false }
  });
}

function isValidVapidPublicKey(key: string | undefined): boolean {
  if (!key || typeof key !== "string" || key.length < 40) return false;
  try {
    const padded = key.replace(/-/g, "+").replace(/_/g, "/");
    const bytes = Buffer.from(padded, "base64");
    return bytes.length === 65 && bytes[0] === 4;
  } catch {
    return false;
  }
}

async function ensurePushConfig(): Promise<{ vapidPublicKey: string }> {
  const sb = service();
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

  // push_webhook_url is set once in the database and is authoritative ظ¤ it is
  // never re-derived from env vars here, so a stray PUSH_WEBHOOK_URL/NEXT_PUBLIC_APP_URL
  // can no longer overwrite the correct URL that the DB trigger posts to.

  if (!isValidVapidPublicKey(cfg?.vapid_public_key) || !cfg?.vapid_private_key) {
    const keys = webpush.generateVAPIDKeys();
    patch.vapid_public_key = keys.publicKey;
    patch.vapid_private_key = keys.privateKey;
  }
  if (!cfg?.push_webhook_secret) patch.push_webhook_secret = randomBytes(32).toString("hex");
  if (patch.vapid_public_key || patch.push_webhook_secret) {
    const { error } = await sb.from("settings").update(patch).eq("id", 1);
    if (error) {
      console.error("[push:ensurePushConfig]", error);
      throw new Error("╪ز╪╣╪░╪▒ ╪ح╪╣╪»╪د╪» ╪ح╪┤╪╣╪د╪▒╪د╪ز ╪د┘╪»┘╪╣.");
    }
  }
  return { vapidPublicKey: patch.vapid_public_key ?? cfg?.vapid_public_key ?? "" };
}

export async function getVapidPublicKeyAction(): Promise<string> {
  const profile = await getCurrentProfile();
  if (!profile) return "";
  const config = await ensurePushConfig();
  return config.vapidPublicKey;
}

export async function savePushSubscriptionAction(formData: FormData): Promise<ActionState> {
  const profile = await getCurrentProfile();
  if (!profile) return { ok: false, message: "╪║┘è╪▒ ┘à╪╡╪▒╪ص." };

  const endpoint = formData.get("endpoint");
  const p256dh = formData.get("p256dh");
  const auth = formData.get("auth");
  const vapidKey = formData.get("vapidKey");
  if (typeof endpoint !== "string" || !endpoint.startsWith("https://")) return { ok: false, message: "╪د╪┤╪ز╪▒╪د┘â ╪║┘è╪▒ ╪╡╪د┘╪ص." };
  if (typeof p256dh !== "string" || p256dh.length < 16) return { ok: false, message: "┘à┘╪ز╪د╪ص ╪║┘è╪▒ ╪╡╪د┘╪ص." };
  if (typeof auth !== "string" || auth.length < 8) return { ok: false, message: "╪▒┘à╪▓ ╪║┘è╪▒ ╪╡╪د┘╪ص." };

  const sb = service();
  const { data: existing } = await sb
    .from("push_subscriptions")
    .select("user_id")
    .eq("endpoint", endpoint)
    .maybeSingle();
  if (existing && existing.user_id !== profile.id) {
    return { ok: false, message: "╪د╪┤╪ز╪▒╪د┘â ╪║┘è╪▒ ╪╡╪د┘╪ص." };
  }
  await sb.from("push_subscriptions").delete().eq("endpoint", endpoint).eq("user_id", profile.id);
  const { error } = await sb.from("push_subscriptions").insert({
    user_id: profile.id,
    endpoint,
    p256dh,
    auth,
    vapid_key: typeof vapidKey === "string" && vapidKey.length > 0 ? vapidKey : null
  });
  if (error) return { ok: false, message: sanitizeActionErrorMessage("push.saveSubscription", error, "╪ز╪╣╪░╪▒ ╪ص┘╪╕ ╪د╪┤╪ز╪▒╪د┘â ╪د┘╪ح╪┤╪╣╪د╪▒╪د╪ز.") };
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
  if (!profile) return { ok: false, message: "╪║┘è╪▒ ┘à╪╡╪▒╪ص." };

  const sb = service();
  const endpoint = formData.get("endpoint");
  if (typeof endpoint === "string" && endpoint) {
    await sb.from("push_subscriptions").delete().eq("endpoint", endpoint).eq("user_id", profile.id);
  } else {
    await sb.from("push_subscriptions").delete().eq("user_id", profile.id);
  }
  return { ok: true, message: "" };
}

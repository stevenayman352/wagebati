import { createClient } from "@supabase/supabase-js";
import { NextRequest } from "next/server";
import { rateLimit } from "@/lib/rate-limit";

type PushConfig = {
  vapidPublicKey: string;
  vapidPrivateKey: string;
  pushWebhookSecret: string;
};

type WebPushModule = { sendNotification: (subscription: { endpoint: string; keys: { p256dh: string; auth: string } }, payload?: string) => Promise<unknown>; setVapidDetails: (subject: string, publicKey: string, privateKey: string) => void };

const PUSH_CONFIG_TTL_MS = 60_000;
const DUPLICATE_DELIVERY_TTL_MS = 30_000;
const DUPLICATE_DELIVERY_MAX = 2000;

let cachedPushConfig: { value: PushConfig; expiresAt: number } | null = null;
let cachedWebPush: { module: WebPushModule; vapidPublicKey: string; vapidPrivateKey: string } | null = null;
const recentDeliveries = new Map<string, number>();

const service = () =>
  createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false }
  });

function pruneRecentDeliveries(now: number) {
  if (recentDeliveries.size <= DUPLICATE_DELIVERY_MAX) return;
  for (const [key, expiresAt] of recentDeliveries) {
    if (expiresAt <= now) recentDeliveries.delete(key);
    if (recentDeliveries.size <= DUPLICATE_DELIVERY_MAX) break;
  }
}

function duplicateDeliveryKey(userId: string, title: string, body: string, url: string) {
  return `${userId}\u0000${title}\u0000${body}\u0000${url}`;
}

function claimDelivery(key: string, now: number) {
  const expiresAt = recentDeliveries.get(key);
  if (expiresAt && expiresAt > now) return false;
  recentDeliveries.set(key, now + DUPLICATE_DELIVERY_TTL_MS);
  pruneRecentDeliveries(now);
  return true;
}

function releaseDelivery(key: string) {
  recentDeliveries.delete(key);
}

async function getPushConfig(sb: ReturnType<typeof service>) {
  const now = Date.now();
  if (cachedPushConfig && cachedPushConfig.expiresAt > now) return cachedPushConfig.value;

  const { data: cfg } = await sb
    .from("settings")
    .select("vapid_public_key, vapid_private_key, push_webhook_secret")
    .eq("id", 1)
    .maybeSingle();

  if (!cfg?.vapid_public_key || !cfg?.vapid_private_key || !cfg?.push_webhook_secret) return null;

  const value: PushConfig = {
    vapidPublicKey: cfg.vapid_public_key,
    vapidPrivateKey: cfg.vapid_private_key,
    pushWebhookSecret: cfg.push_webhook_secret
  };
  cachedPushConfig = { value, expiresAt: now + PUSH_CONFIG_TTL_MS };
  return value;
}

async function getWebPush(cfg: PushConfig) {
  if (
    cachedWebPush &&
    cachedWebPush.vapidPublicKey === cfg.vapidPublicKey &&
    cachedWebPush.vapidPrivateKey === cfg.vapidPrivateKey
  ) {
    return cachedWebPush.module;
  }

  const webpush = (await import("web-push")).default as unknown as WebPushModule;
  webpush.setVapidDetails("mailto:admin@wajebaty.local", cfg.vapidPublicKey, cfg.vapidPrivateKey);
  cachedWebPush = { module: webpush, vapidPublicKey: cfg.vapidPublicKey, vapidPrivateKey: cfg.vapidPrivateKey };
  return webpush;
}

export function _resetPushSendCachesForTests() {
  cachedPushConfig = null;
  cachedWebPush = null;
  recentDeliveries.clear();
}

export async function POST(req: NextRequest) {
  const rl = rateLimit({ request: req, max: 500, windowMs: 60_000 });
  if (!rl.allowed) {
    return Response.json({ error: "rate limited" }, { status: 429 });
  }

  let parsed: { userId?: unknown; title?: unknown; body?: unknown; url?: unknown } = {};
  try {
    parsed = await req.json();
  } catch {
    return Response.json({ error: "invalid json" }, { status: 400 });
  }

  const userId = parsed.userId;
  if (typeof userId !== "string" || !userId) return Response.json({ error: "missing userId" }, { status: 400 });

  const sb = service();
  const cfg = await getPushConfig(sb);

  if (!cfg) {
    return Response.json({ ok: false, error: "push not configured" }, { status: 500 });
  }

  const authHeader = req.headers.get("authorization");
  if (authHeader !== `Bearer ${cfg.pushWebhookSecret}`) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }

  const title = typeof parsed.title === "string" ? parsed.title : "تنبيه واجباتي";
  const body = typeof parsed.body === "string" ? parsed.body : "";
  const url = typeof parsed.url === "string" ? parsed.url : "/";
  const dedupeKey = duplicateDeliveryKey(userId, title, body, url);
  if (!claimDelivery(dedupeKey, Date.now())) {
    return Response.json({ ok: true, duplicate: true, count: 0, failed: 0 });
  }

  try {
    const { data: subs } = await sb
      .from("push_subscriptions")
      .select("endpoint, p256dh, auth, vapid_key")
      .eq("user_id", userId)
      .order("created_at", { ascending: true });

    if (!subs || subs.length === 0) return Response.json({ ok: true, count: 0 });

    const validSubs = subs.filter((sub) => !sub.vapid_key || sub.vapid_key === cfg.vapidPublicKey);
    if (validSubs.length < subs.length) {
      const stale = subs.filter((sub) => sub.vapid_key && sub.vapid_key !== cfg.vapidPublicKey);
      await sb.from("push_subscriptions").delete().in("endpoint", stale.map((s) => s.endpoint));
    }
    if (validSubs.length === 0) return Response.json({ ok: true, count: 0, stale: true });

    const webpush = await getWebPush(cfg);
    const payload = JSON.stringify({ title, body, url });

    const dead: string[] = [];
    const failures: { endpoint: string; status?: number; message: string }[] = [];
    const results = await Promise.all(
      validSubs.map(async (sub) => {
        try {
          await webpush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, payload);
          return true;
        } catch (err) {
          const status = (err as { statusCode?: number })?.statusCode;
          const message = err instanceof Error ? err.message : "unknown error";
          failures.push({ endpoint: sub.endpoint.slice(0, 60) + "...", status, message });
          if (status === 404 || status === 410) dead.push(sub.endpoint);
          return false;
        }
      })
    );

    if (dead.length > 0) await sb.from("push_subscriptions").delete().in("endpoint", dead);

    const count = results.filter(Boolean).length;
    const failed = results.length - count;
    if (failed > 0) {
      console.error(`[push] userId=${userId} delivered=${count} failed=${failed}`, failures);
    }
    return Response.json({ ok: true, count, failed, details: failures.slice(0, 5) });
  } catch (err) {
    // Allow retry when the route failed before/while delivering.
    releaseDelivery(dedupeKey);
    throw err;
  }
}

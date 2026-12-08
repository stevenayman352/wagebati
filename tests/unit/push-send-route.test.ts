import { beforeEach, describe, expect, it, vi } from "vitest";

const sendNotification = vi.fn(async () => ({ statusCode: 201 }));
const setVapidDetails = vi.fn();
const rateLimit = vi.fn(() => ({ allowed: true, remaining: 499, retryAfterMs: 0 }));
const settingsMaybeSingle = vi.fn();
const subsOrder = vi.fn();
const subsEq = vi.fn(() => ({ order: subsOrder }));
const subsSelect = vi.fn(() => ({ eq: subsEq }));
const deleteIn = vi.fn(async () => ({ error: null }));
const deleteEq = vi.fn(() => ({ in: deleteIn }));
const from = vi.fn((table: string) => {
  if (table === "settings") {
    return {
      select: () => ({
        eq: () => ({ maybeSingle: settingsMaybeSingle })
      })
    };
  }
  if (table === "push_subscriptions") {
    return {
      select: subsSelect,
      delete: () => ({ in: deleteIn, eq: deleteEq })
    };
  }
  throw new Error(`unexpected table ${table}`);
});

vi.mock("@/lib/rate-limit", () => ({ rateLimit }));
vi.mock("web-push", () => ({ default: { sendNotification, setVapidDetails } }));
vi.mock("@supabase/supabase-js", () => ({ createClient: () => ({ from }) }));

function makeRequest(body: unknown, authorization = "Bearer secret") {
  return new Request("http://localhost/api/push/send", {
    method: "POST",
    headers: { authorization, "content-type": "application/json" },
    body: JSON.stringify(body)
  });
}

describe("/api/push/send", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role";
    rateLimit.mockReturnValue({ allowed: true, remaining: 499, retryAfterMs: 0 });
    settingsMaybeSingle.mockResolvedValue({
      data: { vapid_public_key: "vk", vapid_private_key: "vpk", push_webhook_secret: "secret" }
    });
    subsOrder.mockResolvedValue({
      data: [{ endpoint: "https://push.example/1", p256dh: "p", auth: "a", vapid_key: "vk" }]
    });
  });

  it("rejects unauthorized requests", async () => {
    const { POST, _resetPushSendCachesForTests } = await import("@/app/api/push/send/route");
    _resetPushSendCachesForTests();
    const res = await POST(makeRequest({ userId: "u1" }, "Bearer wrong") as unknown as import("next/server").NextRequest);
    expect(res.status).toBe(401);
  });

  it("dedupes identical payloads in a short window", async () => {
    const { POST, _resetPushSendCachesForTests } = await import("@/app/api/push/send/route");
    _resetPushSendCachesForTests();
    const body = { userId: "u1", title: "t", body: "b", url: "/s" };
    const r1 = await POST(makeRequest(body) as unknown as import("next/server").NextRequest);
    const r2 = await POST(makeRequest(body) as unknown as import("next/server").NextRequest);
    expect((await r1.json()).duplicate).not.toBe(true);
    expect((await r2.json()).duplicate).toBe(true);
    expect(sendNotification).toHaveBeenCalledTimes(1);
  });

  it("releases dedupe claim when delivery throws before send", async () => {
    subsOrder.mockRejectedValueOnce(new Error("db fail")).mockResolvedValueOnce({
      data: [{ endpoint: "https://push.example/1", p256dh: "p", auth: "a", vapid_key: "vk" }]
    });
    const { POST, _resetPushSendCachesForTests } = await import("@/app/api/push/send/route");
    _resetPushSendCachesForTests();
    const body = { userId: "u1", title: "t", body: "b", url: "/s" };
    await expect(POST(makeRequest(body) as unknown as import("next/server").NextRequest)).rejects.toThrow("db fail");
    const r2 = await POST(makeRequest(body) as unknown as import("next/server").NextRequest);
    expect((await r2.json()).ok).toBe(true);
    expect(sendNotification).toHaveBeenCalledTimes(1);
  });
});

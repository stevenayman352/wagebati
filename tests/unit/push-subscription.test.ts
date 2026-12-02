import { describe, it, expect } from "vitest";
import { isPushSubscriptionCurrent, type PushBootstrap } from "@/lib/push-subscription";

const key = "B".repeat(87);

function bootstrap(overrides: Partial<PushBootstrap> = {}): PushBootstrap {
  return { vapidKey: key, subscriptions: [], ...overrides };
}

describe("isPushSubscriptionCurrent", () => {
  it("is true when the device endpoint is saved with the current key", () => {
    expect(
      isPushSubscriptionCurrent(
        bootstrap({ subscriptions: [{ endpoint: "https://push/1", vapidKey: key }] }),
        "https://push/1"
      )
    ).toBe(true);
  });

  it("is false when the endpoint is not saved yet", () => {
    expect(
      isPushSubscriptionCurrent(
        bootstrap({ subscriptions: [{ endpoint: "https://push/2", vapidKey: key }] }),
        "https://push/1"
      )
    ).toBe(false);
  });

  it("is false when the saved subscription uses a different VAPID key", () => {
    expect(
      isPushSubscriptionCurrent(
        bootstrap({ subscriptions: [{ endpoint: "https://push/1", vapidKey: "old" }] }),
        "https://push/1"
      )
    ).toBe(false);
  });

  it("is false without a current key or an existing endpoint", () => {
    expect(isPushSubscriptionCurrent(bootstrap({ vapidKey: null }), "https://push/1")).toBe(false);
    expect(isPushSubscriptionCurrent(bootstrap(), null)).toBe(false);
    expect(isPushSubscriptionCurrent(null, "https://push/1")).toBe(false);
  });

  it("finds the matching device among several saved subscriptions", () => {
    expect(
      isPushSubscriptionCurrent(
        bootstrap({
          subscriptions: [
            { endpoint: "https://push/phone", vapidKey: key },
            { endpoint: "https://push/laptop", vapidKey: key }
          ]
        }),
        "https://push/laptop"
      )
    ).toBe(true);
  });
});

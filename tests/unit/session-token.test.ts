import { describe, it, expect } from "vitest";
import { subjectFromAccessToken } from "@/lib/session-token";

function jwt(payload: Record<string, unknown>) {
  const encode = (value: object) =>
    Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${encode({ alg: "HS256", typ: "JWT" })}.${encode(payload)}.signature`;
}

describe("subjectFromAccessToken", () => {
  it("reads the sub claim of a JWT", () => {
    expect(subjectFromAccessToken(jwt({ sub: "user-123", role: "authenticated" }))).toBe(
      "user-123"
    );
  });

  it("returns null for a token without a sub claim", () => {
    expect(subjectFromAccessToken(jwt({ role: "authenticated" }))).toBeNull();
    expect(subjectFromAccessToken(jwt({ sub: "" }))).toBeNull();
    expect(subjectFromAccessToken(jwt({ sub: 42 }))).toBeNull();
  });

  it("returns null instead of throwing for an opaque or malformed token", () => {
    expect(subjectFromAccessToken("not-a-jwt")).toBeNull();
    expect(subjectFromAccessToken("a.b")).toBeNull();
    expect(subjectFromAccessToken("a.!!!not-base64!!!.c")).toBeNull();
    expect(subjectFromAccessToken("")).toBeNull();
  });
});

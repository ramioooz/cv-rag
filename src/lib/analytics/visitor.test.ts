import { afterEach, expect, it, vi } from "vitest";
import { newVisitIdentity } from "./visitor";

afterEach(() => vi.unstubAllEnvs());

it("keeps a visitor across requests and starts a new session after inactivity", () => {
  vi.stubEnv("IP_HASH_SALT", "test-secret-with-at-least-thirty-two-bytes");
  const first = newVisitIdentity(undefined, undefined, 1_000);
  const resumed = newVisitIdentity(first.visitorCookie, first.sessionCookie, 1_000 + 29 * 60_000);
  expect(resumed.visitorId).toBe(first.visitorId);
  expect(resumed.sessionId).toBe(first.sessionId);
  const later = newVisitIdentity(first.visitorCookie, first.sessionCookie, 1_000 + 31 * 60_000);
  expect(later.visitorId).toBe(first.visitorId);
  expect(later.sessionId).not.toBe(first.sessionId);
});

it("replaces tampered identity cookies", () => {
  vi.stubEnv("IP_HASH_SALT", "test-secret-with-at-least-thirty-two-bytes");
  const first = newVisitIdentity(undefined, undefined, 1_000);
  const altered = newVisitIdentity(first.visitorCookie + "x", first.sessionCookie, 2_000);
  expect(altered.visitorId).not.toBe(first.visitorId);
});

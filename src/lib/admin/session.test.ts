import { describe, expect, it } from "vitest";
import { createSession, passwordMatches, verifySession } from "./session";

const secret = "example-session-secret-with-at-least-32-bytes";
const now = 1_000_000;

describe("admin session", () => {
  it("validates only a correctly signed, unexpired session", () => {
    const token = createSession(secret, now);
    expect(verifySession(token, secret, now)).toBe(true);
    expect(verifySession(token, secret, now + 8 * 60 * 60)).toBe(false);
    expect(verifySession(token, secret + "wrong", now)).toBe(false);
    expect(verifySession(token + "x", secret, now)).toBe(false);
    expect(verifySession(undefined, secret, now)).toBe(false);
  });

  it("requires the configured password", () => {
    expect(passwordMatches("correct", "correct")).toBe(true);
    expect(passwordMatches("incorrect", "correct")).toBe(false);
    expect(passwordMatches("", "")).toBe(false);
  });
});

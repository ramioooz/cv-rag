import { createHmac } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { chatClientId } from "./client-id";

const salt = "test-secret-with-more-than-32-bytes";

beforeEach(() => {
  vi.stubEnv("VERCEL", undefined);
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("CHAT_TRUSTED_IP_HEADER", undefined);
  vi.stubEnv("IP_HASH_SALT", salt);
});
afterEach(() => vi.unstubAllEnvs());

it("uses the Vercel-supplied address instead of a caller's forwarded address", () => {
  vi.stubEnv("VERCEL", "1");
  expect(chatClientId(new Headers({
    "x-vercel-forwarded-for": "203.0.113.1",
    "x-forwarded-for": "198.51.100.3",
  }))).toBe(createHmac("sha256", salt).update("chat-ip:v1:203.0.113.1").digest("hex"));
});

it("requires an explicit trust setting on other production hosts", () => {
  const headers = new Headers({ "x-forwarded-for": "203.0.113.1", "x-portfolio-client-ip": "203.0.113.2" });
  expect(() => chatClientId(headers)).toThrow();
  vi.stubEnv("CHAT_TRUSTED_IP_HEADER", "x-portfolio-client-ip");
  expect(chatClientId(headers)).toBe(createHmac("sha256", salt).update("chat-ip:v1:203.0.113.2").digest("hex"));
});

it.each(["", "203.0.113.1, 203.0.113.2", "203.0.113.1:443", "fe80::1%en0"])(
  "rejects a missing or ambiguous proxy address %j",
  (address) => {
    vi.stubEnv("VERCEL", "1");
    expect(() => chatClientId(new Headers({ "x-vercel-forwarded-for": address }))).toThrow();
  },
);

it("normalizes equivalent IPv6 addresses", () => {
  vi.stubEnv("VERCEL", "1");
  const hash = (ip: string) => chatClientId(new Headers({ "x-vercel-forwarded-for": ip }));
  expect(hash("2001:0DB8:0:0:0:0:0:1")).toBe(hash("2001:db8::1"));
  expect(hash("::ffff:203.0.113.1")).toBe(hash("203.0.113.1"));
});

it("uses a shared development bucket and ignores untrusted forwarding headers", () => {
  vi.stubEnv("NODE_ENV", "development");
  expect(chatClientId(new Headers({ "x-forwarded-for": "203.0.113.1" }))).toBe(chatClientId(new Headers()));
});

it("rejects a missing or short hashing secret", () => {
  vi.stubEnv("VERCEL", "1");
  vi.stubEnv("IP_HASH_SALT", "short");
  expect(() => chatClientId(new Headers({ "x-vercel-forwarded-for": "203.0.113.1" }))).toThrow("IP_HASH_SALT");
});

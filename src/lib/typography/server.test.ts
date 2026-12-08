import { afterEach, expect, it, vi } from "vitest";
import { getSiteTypography, readTypography } from "./server";
const { supabaseRequest } = vi.hoisted(() => ({ supabaseRequest: vi.fn() }));
vi.mock("../supabase/server", () => ({ supabaseRequest }));
vi.mock("next/cache", () => ({ unstable_cache: (fn: unknown) => fn }));
afterEach(() => vi.resetAllMocks());

it("keeps pages readable with Technical when the settings database is unavailable", async () => {
  supabaseRequest.mockRejectedValue(new Error("offline"));
  await expect(getSiteTypography()).resolves.toBe("technical");
  await expect(readTypography()).rejects.toThrow();
});
it.each([null, [{}], [{ preset: "invalid" }], [{ preset: "modern" }, { preset: "editorial" }]])("rejects malformed saved settings while allowing the public fallback", async rows => {
  supabaseRequest.mockImplementation(async () => Response.json(rows));
  await expect(readTypography()).rejects.toThrow();
  await expect(getSiteTypography()).resolves.toBe("technical");
});

import { describe, expect, it } from "vitest";
import { adminErrorDetail, adminResponseError } from "./error-detail";

describe("admin error details", () => {
  it("shows useful exception messages without exposing credentials", () => {
    expect(adminErrorDetail(new Error("Invalid Gemini API key AIza123456789012345678901234567890"), "fallback"))
      .toBe("Invalid Gemini API key [redacted]");
  });

  it("extracts database messages and details from failed responses", async () => {
    const response = Response.json({ message: "function is missing", details: "Could not find function signature" }, { status: 404 });
    await expect(adminResponseError(response, "fallback")).resolves.toBe("function is missing: Could not find function signature");
  });

  it("uses a fallback when an upstream response has no useful error", async () => {
    await expect(adminResponseError(new Response("<html>upstream error</html>", { status: 502 }), "fallback"))
      .resolves.toBe("fallback");
  });
});

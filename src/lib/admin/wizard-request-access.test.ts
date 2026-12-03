import { beforeEach, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { requireAdminMock, readinessMock } = vi.hoisted(() => ({
  requireAdminMock: vi.fn(),
  readinessMock: vi.fn(),
}));

vi.mock("./access", () => ({ requireAdmin: requireAdminMock }));
vi.mock("./provider-readiness", () => ({ getProviderSetupReadiness: readinessMock }));

import { requireAdminWizardRequestAccess } from "./wizard-request-access";

const request = new NextRequest("https://portfolio.test/api/admin/resume/upload", { method: "POST" });

beforeEach(() => {
  requireAdminMock.mockReset().mockReturnValue(undefined);
  readinessMock.mockReset().mockResolvedValue({ chat: false, embedding: false, ready: false });
});

it("checks administrator authentication before provider readiness", async () => {
  const denied = new Response("Unauthorized", { status: 401 });
  requireAdminMock.mockReturnValue(denied);

  expect(await requireAdminWizardRequestAccess(request)).toBe(denied);
  expect(readinessMock).not.toHaveBeenCalled();
});

it("rejects a signed-in administrator while provider setup is incomplete", async () => {
  const response = await requireAdminWizardRequestAccess(request);

  expect(response?.status).toBe(409);
  expect(response?.headers.get("cache-control")).toBe("no-store");
  expect(await response?.json()).toEqual({ error: "Complete and test both provider settings before using the RAG Wizard." });
});

it("allows Wizard requests after both provider tests pass", async () => {
  readinessMock.mockResolvedValue({ chat: true, embedding: true, ready: true });

  expect(await requireAdminWizardRequestAccess(request)).toBeUndefined();
});

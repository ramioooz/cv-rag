import { beforeEach, expect, it, vi } from "vitest";

const { cookiesMock, redirectMock, hasAdminSessionMock, readinessMock } = vi.hoisted(() => ({
  cookiesMock: vi.fn(),
  redirectMock: vi.fn((path: string) => { throw new Error(`redirect:${path}`); }),
  hasAdminSessionMock: vi.fn(),
  readinessMock: vi.fn(),
}));

vi.mock("next/headers", () => ({ cookies: cookiesMock }));
vi.mock("next/navigation", () => ({ redirect: redirectMock }));
vi.mock("./access", () => ({ hasAdminSession: hasAdminSessionMock }));
vi.mock("./provider-readiness", () => ({ getProviderSetupReadiness: readinessMock }));

import { requireAdminPageAccess, requireAdminWizardPageAccess } from "./page-access";

beforeEach(() => {
  cookiesMock.mockReset().mockResolvedValue({ get: () => ({ value: "invalid-session" }) });
  redirectMock.mockClear();
  hasAdminSessionMock.mockReset().mockReturnValue(false);
  readinessMock.mockReset().mockResolvedValue({ chat: false, embedding: false, ready: false });
});

it("redirects an unauthenticated page request to sign-in with its local destination", async () => {
  await expect(requireAdminPageAccess("/admin/rag-wizard"))
    .rejects.toThrow("redirect:/admin/sign-in?next=%2Fadmin%2Frag-wizard");
  expect(redirectMock).toHaveBeenCalledWith("/admin/sign-in?next=%2Fadmin%2Frag-wizard");
});

it("checks the admin session before checking Wizard readiness", async () => {
  await expect(requireAdminWizardPageAccess())
    .rejects.toThrow("redirect:/admin/sign-in?next=%2Fadmin%2Frag-wizard");
  expect(readinessMock).not.toHaveBeenCalled();
});

it("redirects an authenticated administrator while either provider test is missing", async () => {
  hasAdminSessionMock.mockReturnValue(true);
  readinessMock.mockResolvedValue({ chat: true, embedding: false, ready: false });

  await expect(requireAdminWizardPageAccess()).rejects.toThrow("redirect:/admin/provider-settings?setup=required");
  expect(readinessMock).toHaveBeenCalledOnce();
});

it("allows the Wizard when both provider tests match the current settings", async () => {
  hasAdminSessionMock.mockReturnValue(true);
  readinessMock.mockResolvedValue({ chat: true, embedding: true, ready: true });

  await expect(requireAdminWizardPageAccess()).resolves.toBeUndefined();
  expect(redirectMock).not.toHaveBeenCalled();
});

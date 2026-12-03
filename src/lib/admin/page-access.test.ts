import { beforeEach, expect, it, vi } from "vitest";

const { cookiesMock, redirectMock } = vi.hoisted(() => ({
  cookiesMock: vi.fn(),
  redirectMock: vi.fn((path: string) => { throw new Error(`redirect:${path}`); }),
}));

vi.mock("next/headers", () => ({ cookies: cookiesMock }));
vi.mock("next/navigation", () => ({ redirect: redirectMock }));
vi.mock("./access", () => ({ hasAdminSession: () => false }));

import { requireAdminPageAccess } from "./page-access";

beforeEach(() => {
  cookiesMock.mockReset().mockResolvedValue({ get: () => ({ value: "invalid-session" }) });
  redirectMock.mockClear();
});

it("redirects an unauthenticated page request to sign-in with its local destination", async () => {
  await expect(requireAdminPageAccess("/admin/rag-wizard"))
    .rejects.toThrow("redirect:/admin/sign-in?next=%2Fadmin%2Frag-wizard");
  expect(redirectMock).toHaveBeenCalledWith("/admin/sign-in?next=%2Fadmin%2Frag-wizard");
});

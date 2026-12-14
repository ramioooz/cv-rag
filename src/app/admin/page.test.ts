import { beforeEach, expect, it, vi } from "vitest";
import { redirect } from "next/navigation";
import { requireAdminPageAccess } from "../../lib/admin/page-access";
import { readActivePortfolioProfile } from "../../lib/portfolio/profile";
import AdminPage from "./page";

vi.mock("next/navigation", () => ({
  redirect: vi.fn((path: string) => { throw new Error(`redirect:${path}`); }),
}));
vi.mock("../../lib/admin/page-access", () => ({ requireAdminPageAccess: vi.fn() }));
vi.mock("../../lib/portfolio/profile", () => ({ readActivePortfolioProfile: vi.fn() }));

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireAdminPageAccess).mockReset().mockResolvedValue(undefined);
  vi.mocked(readActivePortfolioProfile).mockReset();
});

it("checks authentication before reading the profile", async () => {
  vi.mocked(requireAdminPageAccess).mockRejectedValue(new Error("sign-in required"));

  await expect(AdminPage()).rejects.toThrow("sign-in required");
  expect(requireAdminPageAccess).toHaveBeenCalledWith("/admin");
  expect(readActivePortfolioProfile).not.toHaveBeenCalled();
});

it.each([
  ["no_resume", "/admin/provider-settings"],
  ["profile_pending", "/admin/provider-settings"],
  ["published", "/admin/rag-wizard"],
] as const)("routes a %s profile to %s", async (status, destination) => {
  vi.mocked(readActivePortfolioProfile).mockResolvedValue({ status } as Awaited<ReturnType<typeof readActivePortfolioProfile>>);

  await expect(AdminPage()).rejects.toThrow(`redirect:${destination}`);
  expect(redirect).toHaveBeenCalledWith(destination);
});

it("opens Provider Settings when publication status is unavailable", async () => {
  vi.mocked(readActivePortfolioProfile).mockRejectedValue(new Error("unavailable"));

  await expect(AdminPage()).rejects.toThrow("redirect:/admin/provider-settings");
});

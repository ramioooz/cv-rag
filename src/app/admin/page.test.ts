import { expect, it, vi } from "vitest";
import { redirect } from "next/navigation";
import AdminPage from "./page";

vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

it("redirects the admin root to Provider Settings", () => {
  AdminPage();
  expect(redirect).toHaveBeenCalledWith("/admin/provider-settings");
});

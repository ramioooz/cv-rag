import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";
import type { ActivePortfolioProfile } from "../../lib/portfolio/profile";
import { readActivePortfolioProfile, readActiveResumeChunks } from "../../lib/portfolio/profile";
import { readActiveResumeDownload } from "../../lib/resume/download";
import AdminPage from "./page";

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => ({ value: "session" }) }) }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("../../lib/admin/access", () => ({ hasAdminSession: () => true }));
vi.mock("../../lib/admin/session", () => ({ sessionCookie: "admin-session" }));
vi.mock("../../lib/portfolio/profile", () => ({ readActivePortfolioProfile: vi.fn(), readActiveResumeChunks: vi.fn() }));
vi.mock("../../lib/resume/download", () => ({ readActiveResumeDownload: vi.fn() }));
vi.mock("./resume-editor", () => ({ default: ({ firstUpload }: { firstUpload?: boolean }) => firstUpload ? "FIRST_UPLOAD_RESUME" : "RESUME_UPLOAD" }));
vi.mock("./resume-download", () => ({ default: () => "PUBLIC_RESUME_DOWNLOAD" }));
vi.mock("./ingestion-history", () => ({ default: () => "INGESTION_HISTORY" }));
vi.mock("./profile-editor", () => ({ default: () => "PORTFOLIO_PROFILE" }));
vi.mock("./public-profile-settings", () => ({ default: () => "PUBLIC_PROFILE_SETTINGS" }));
vi.mock("./test-chat", () => ({ default: () => "TEST_CHAT" }));
vi.mock("./system-controls", () => ({ default: () => "SYSTEM_CONTROLS" }));
vi.mock("./provider-settings", () => ({ default: () => "PROVIDER_SETTINGS" }));

const id = "11111111-1111-4111-8111-111111111111";
const profile = { name: "Example Person", experience: [], projects: [], skills: [] };

async function adminMarkup() {
  return renderToStaticMarkup(await AdminPage());
}

beforeEach(() => {
  vi.mocked(readActivePortfolioProfile).mockReset();
  vi.mocked(readActiveResumeChunks).mockReset().mockResolvedValue([]);
  vi.mocked(readActiveResumeDownload).mockReset().mockResolvedValue({
    activeResumeId: id, filename: "resume.pdf", approved: false, storagePath: null,
  });
});

function givenPortfolio(active: ActivePortfolioProfile | null) {
  if (active) {
    vi.mocked(readActivePortfolioProfile).mockResolvedValue(active);
  } else {
    vi.mocked(readActivePortfolioProfile).mockRejectedValue(new Error("Portfolio unavailable"));
  }
}

it("opens Provider Settings by default and keeps System Settings separate", async () => {
  givenPortfolio({ status: "no_resume", activeResumeId: null, profile: null });

  const html = await adminMarkup();

  expect(html).toContain('aria-label="Administration pages"');
  expect(html).toContain('aria-current="page"');
  expect(html).toContain("RAG Wizard</span>");
  expect(html).toContain("System Settings</span>");
  expect(html).toContain("Provider Settings</span>");
  expect(html).toContain('aria-label="Provider Settings"');
  expect(html).not.toContain('aria-label="Provider Settings" hidden=""');
  expect(html).toContain("Public profile settings</span>");
  expect(html).toContain('aria-label="System Settings" hidden=""');
  expect(html).toContain('aria-label="Public profile settings" hidden=""');
  expect(html).toContain("FIRST_UPLOAD_RESUME");
  expect(html).toContain("SYSTEM_CONTROLS");
  expect(html).toContain("PROVIDER_SETTINGS");
  expect(html).toContain("PUBLIC_PROFILE_SETTINGS");
  expect(html).not.toContain("PUBLIC_RESUME_DOWNLOAD");
  expect(html).not.toContain("INGESTION_HISTORY");
  expect(html).not.toContain("PORTFOLIO_PROFILE");
  expect(html).not.toContain("TEST_CHAT");
});

it("does not enable first-upload review when active resume state cannot be loaded", async () => {
  givenPortfolio(null);
  const html = await adminMarkup();
  expect(html).toContain("Portfolio unavailable");
  expect(html).not.toContain("FIRST_UPLOAD_RESUME");
  expect(html).not.toContain("RESUME_UPLOAD");
});

it("keeps published résumé administration within the wizard", async () => {
  givenPortfolio({ status: "published", activeResumeId: id, profile });

  const html = await adminMarkup();

  expect(html).toContain("RESUME_UPLOAD");
  expect(html).toContain('aria-current="page"');
  expect(html).toContain("SYSTEM_CONTROLS");
  expect(html).toContain("PROVIDER_SETTINGS");
  expect(html).toContain("PUBLIC_PROFILE_SETTINGS");
  expect(html).not.toContain("PUBLIC_RESUME_DOWNLOAD");
  expect(html).not.toContain("INGESTION_HISTORY");
  expect(html).not.toContain("PORTFOLIO_PROFILE");
  expect(html).not.toContain("TEST_CHAT");
});

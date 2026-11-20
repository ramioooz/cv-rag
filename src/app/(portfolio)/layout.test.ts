import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import PortfolioLayout from "./layout";

vi.mock("server-only", () => ({}));

const id = "11111111-1111-4111-8111-111111111111";
const replacement = "22222222-2222-4222-8222-222222222222";
let activeResumeId: string;
let download: { activeResumeId: string; filename: string; storagePath: string | null; approved: boolean } | null;
let unavailable: boolean;

async function navigation() {
  const html = renderToStaticMarkup(await PortfolioLayout({ children: "Portfolio content" }));
  expect(html).toContain("Portfolio content");
  return html.match(/<nav\b[^>]*>[\s\S]*?<\/nav>/)?.[0] ?? "";
}

beforeEach(() => {
  activeResumeId = id;
  download = { activeResumeId: id, filename: "original.pdf", storagePath: "private/original.pdf", approved: true };
  unavailable = false;
  vi.stubEnv("SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "sb_secret_fake");
  vi.stubGlobal("fetch", async (url: URL) => {
    if (url.pathname.endsWith("read_active_portfolio_profile")) {
      return Response.json({
        status: "published", activeResumeId,
        profile: { name: "Example Person", experience: [], projects: [], skills: [], contact: { email: "public@example.com" } },
      });
    }
    if (unavailable) throw new Error("Database unavailable");
    return Response.json(download);
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("offers a direct PDF download after Contact for the approved active resume", async () => {
  const nav = await navigation();
  expect(nav).toContain(`href="/api/resume/download?ingestionId=${id}"`);
  expect(nav).toMatch(/<a\b[^>]*\bdownload=""[^>]*>Download CV<\/a>/);
  expect(nav.indexOf("Download CV")).toBeGreaterThan(nav.indexOf(">Contact</a>"));
});

it("hides the download when consent is disabled", async () => {
  download!.approved = false;
  expect(await navigation()).not.toContain("Download CV");
});

it("hides the download on a new page load after consent is revoked", async () => {
  expect(await navigation()).toContain("Download CV");
  download!.approved = false;
  expect(await navigation()).not.toContain("Download CV");
});

it("requires fresh consent after the active resume is replaced", async () => {
  activeResumeId = replacement;
  download = { ...download!, activeResumeId: replacement, approved: false };
  expect(await navigation()).not.toContain("Download CV");
});

it("does not show a stale approval for another resume", async () => {
  activeResumeId = replacement;
  expect(await navigation()).not.toContain("Download CV");
});

it.each(["no-active", "missing-file", "unavailable"])("keeps navigation usable when download state is %s", async (condition) => {
  if (condition === "no-active") download = null;
  if (condition === "missing-file") download!.storagePath = null;
  if (condition === "unavailable") unavailable = true;
  const nav = await navigation();
  expect(nav).toContain(">Home</a>");
  expect(nav).not.toContain("Download CV");
});

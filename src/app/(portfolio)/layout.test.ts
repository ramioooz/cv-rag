import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import PortfolioLayout from "./layout";

vi.mock("server-only", () => ({}));

const id = "11111111-1111-4111-8111-111111111111";
const replacement = "22222222-2222-4222-8222-222222222222";
let activeResumeId: string;
let download: { activeResumeId: string; filename: string; storagePath: string | null; approved: boolean } | null;
let unavailable: boolean;
let reads: string[];

async function navigation() {
  const html = renderToStaticMarkup(await PortfolioLayout({ children: "Portfolio content" }));
  expect(html).toContain("Portfolio content");
  return html.match(/<nav\b[^>]*>[\s\S]*?<\/nav>/)?.[0] ?? "";
}

beforeEach(() => {
  activeResumeId = id;
  download = { activeResumeId: id, filename: "original.pdf", storagePath: "private/original.pdf", approved: true };
  unavailable = false;
  reads = [];
  vi.stubEnv("SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "sb_secret_fake");
  vi.stubGlobal("fetch", async (url: URL) => {
    reads.push(url.pathname);
    if (unavailable) throw new Error("Database unavailable");
    if (!url.pathname.endsWith("read_active_portfolio_release")) throw new Error("Independent release reads are disallowed");
    return Response.json({
      state: { status: "published", activeResumeId,
        profile: { name: "Example Person", experience: [], projects: [], skills: [], contact: { email: "public@example.com" } } },
      download,
    });
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("opens the approved CV in a new tab after Contact", async () => {
  const nav = await navigation();
  expect(reads).toEqual(["/rest/v1/rpc/read_active_portfolio_release"]);
  expect(nav).toContain(`href="/api/resume/download?ingestionId=${id}"`);
  const link = nav.match(/<a\b[^>]*>View CV<\/a>/)?.[0];
  expect(link).toContain('target="_blank"');
  expect(link).toContain('rel="noopener noreferrer"');
  expect(link).not.toMatch(/\sdownload(?:=|\s|>)/);
  expect(nav.indexOf("View CV")).toBeGreaterThan(nav.indexOf(">Contact</a>"));
});

it("hides the download when consent is disabled", async () => {
  download!.approved = false;
  expect(await navigation()).not.toContain("View CV");
});

it("hides the download on a new page load after consent is revoked", async () => {
  expect(await navigation()).toContain("View CV");
  download!.approved = false;
  expect(await navigation()).not.toContain("View CV");
});

it("requires fresh consent after the active resume is replaced", async () => {
  activeResumeId = replacement;
  download = { ...download!, activeResumeId: replacement, approved: false };
  expect(await navigation()).not.toContain("View CV");
});

it("does not show a stale approval for another resume", async () => {
  activeResumeId = replacement;
  expect(await navigation()).not.toContain("View CV");
});

it.each(["no-active", "missing-file", "unavailable"])("keeps navigation usable when download state is %s", async (condition) => {
  if (condition === "no-active") download = null;
  if (condition === "missing-file") download!.storagePath = null;
  if (condition === "unavailable") unavailable = true;
  const nav = await navigation();
  expect(nav).toContain(">Home</a>");
  expect(nav).not.toContain("View CV");
});

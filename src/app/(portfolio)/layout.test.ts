import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import PortfolioLayout from "./layout";

vi.mock("server-only", () => ({}));

const id = "11111111-1111-4111-8111-111111111111";
const replacement = "22222222-2222-4222-8222-222222222222";
let activeResumeId: string;
let download: { activeResumeId: string; filename: string; storagePath: string | null; approved: boolean } | null;
let unavailable: boolean;
let repositoryVisible: boolean;

async function navigation() {
  const html = renderToStaticMarkup(await PortfolioLayout({ children: "Portfolio content" }));
  expect(html).toContain("Portfolio content");
  return html.match(/<nav\b[^>]*>[\s\S]*?<\/nav>/)?.[0] ?? "";
}

beforeEach(() => {
  activeResumeId = id;
  download = { activeResumeId: id, filename: "original.pdf", storagePath: "private/original.pdf", approved: true };
  unavailable = false;
  repositoryVisible = true;
  vi.stubEnv("SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "sb_secret_fake");
  vi.stubGlobal("fetch", async (input: URL | string) => {
    const url = new URL(input);
    if (url.pathname.endsWith("read_active_portfolio_profile")) {
      return Response.json({
        status: "published", activeResumeId,
        portraitVisible: false, repositoryLinkVisible: repositoryVisible,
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

it("opens the approved active CV as the first item in More", async () => {
  const nav = await navigation();
  expect(nav).toContain(`href="/api/resume/download?ingestionId=${id}&amp;disposition=inline"`);
  expect(nav).toMatch(/<a\b[^>]*\btarget="_blank"[^>]*>[\s\S]*?View CV<\/a>/);
  expect(nav).not.toContain('download=""');
  expect(nav.indexOf("View CV")).toBeGreaterThan(nav.indexOf("Contact</a>"));
  const more = nav.match(/<summary[^>]*>\s*More[\s\S]*?<\/details>/)?.[0] ?? "";
  expect(more.indexOf("View CV")).toBeGreaterThan(-1);
  expect(more.indexOf("View CV")).toBeLessThan(more.indexOf("Privacy information"));
  expect(nav).toMatch(/<a\b(?=[^>]*href="\/admin")(?=[^>]*target="_blank")(?=[^>]*rel="noopener noreferrer")[^>]*>[\s\S]*?Admin[\s\S]*?<\/a>/);
});

it("hides CV viewing when consent is disabled", async () => {
  download!.approved = false;
  expect(await navigation()).not.toContain("View CV");
});

it("hides CV viewing on a new page load after consent is revoked", async () => {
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
  expect(nav).toContain(">Explore<");
  expect(nav).toContain('href="/contact"');
  expect(nav).not.toContain("View CV");
});


it("shows the starter attribution only in the footer when enabled", async () => {
  const html = renderToStaticMarkup(await PortfolioLayout({ children: "Portfolio content" }));
  const nav = html.match(/<nav\b[^>]*>[\s\S]*?<\/nav>/)?.[0] ?? "";
  const footer = html.match(/<footer\b[^>]*>[\s\S]*?<\/footer>/)?.[0] ?? "";
  expect(nav).not.toContain("Source repository");
  expect(nav).not.toContain("GitHub");
  expect(footer).toContain("Powered by");
  expect(footer).toContain("CV-RAG");
  expect(footer).toContain("https://cvrag.com");
  expect(footer).toMatch(/<a\b[^>]*href="https:\/\/cvrag\.com"[^>]*target="_blank"[^>]*rel="noopener noreferrer"/);
});

it("hides the footer attribution when the existing setting is disabled", async () => {
  repositoryVisible = false;
  const html = renderToStaticMarkup(await PortfolioLayout({ children: "Portfolio content" }));
  expect(html).not.toContain("CV-RAG");
  expect(html).toContain("Privacy information");
});

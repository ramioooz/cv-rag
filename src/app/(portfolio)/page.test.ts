import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";
import type { ActivePortfolioProfile } from "../../lib/portfolio/profile";
import Home from "./page";
import { readPortfolio } from "./sections";

vi.mock("server-only", () => ({}));
vi.mock("./sections", () => ({
  readPortfolio: vi.fn(),
  visibleSections: vi.fn(() => []),
}));
vi.mock("./visitor-chat", () => ({ default: () => "VISITOR_CHAT" }));

const id = "11111111-1111-4111-8111-111111111111";
const profile = { name: "Example Person", experience: [], projects: [], skills: [] };

async function homeMarkup() {
  return renderToStaticMarkup(await Home());
}

beforeEach(() => {
  vi.mocked(readPortfolio).mockReset();
});

function givenPortfolio(portfolio: ActivePortfolioProfile | null) {
  vi.mocked(readPortfolio).mockResolvedValue(portfolio);
}

it("hides visitor chat when no resume is published", async () => {
  givenPortfolio({ status: "no_resume", activeResumeId: null, profile: null });

  const html = await homeMarkup();

  expect(html).toContain(">Portfolio</h1>");
  expect(html).toContain("No résumé published yet.");
  expect(html).toContain('href="/admin">Open administration</a>');
  expect(html).not.toContain("VISITOR_CHAT");
});

it("hides visitor chat while the portfolio profile is pending", async () => {
  givenPortfolio({ status: "profile_pending", activeResumeId: id, profile: null });

  expect(await homeMarkup()).not.toContain("VISITOR_CHAT");
});

it("shows visitor chat for a published profile with no section cards", async () => {
  givenPortfolio({ status: "published", activeResumeId: id, profile });

  const html = await homeMarkup();

  expect(html).toContain(">Example Person</h1>");
  expect(html).toContain("VISITOR_CHAT");
});

it("hides visitor chat when the active release is unavailable", async () => {
  givenPortfolio(null);

  expect(await homeMarkup()).not.toContain("VISITOR_CHAT");
});

import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { expect, it, vi } from "vitest";
import SystemControls from "./system-controls";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

it("explains the reset scope and exposes an explicit start-over control", () => {
  const html = renderToStaticMarkup(createElement(SystemControls));

  expect(html).toContain("System-wide controls");
  expect(html).toContain("Provider request budgets");
  expect(html).toContain("Chat requests");
  expect(html).toContain("Per minute");
  expect(html).toContain("Résumé embeddings");
  expect(html).toContain("Per day");
  expect(html).toContain("Danger zone");
  expect(html).toContain("uploaded résumé PDF");
  expect(html).toContain("prepared chunks and embeddings");
  expect(html).toContain("published profile");
  expect(html).toContain("ingestion history");
  expect(html).toContain("Reset portfolio data");
});

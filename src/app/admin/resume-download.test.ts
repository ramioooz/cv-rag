import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import ResumeDownload from "./resume-download";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const id = "11111111-1111-4111-8111-111111111111";

it.each([true, false])("shows saved CV access %s and exposes a viewer only when approved", (approved) => {
  const html = renderToStaticMarkup(createElement(ResumeDownload, {
    active: { activeResumeId: id, filename: "original.pdf", approved },
  }));
  const checkbox = html.match(/<input[^>]*id="public-resume-download"[^>]*>/)?.[0];
  expect(checkbox).toBeDefined();
  expect(checkbox?.includes('checked=""')).toBe(approved);
  expect(html.includes(`/api/resume/download?ingestionId=${id}&amp;disposition=inline`)).toBe(approved);
  expect(html).toContain("Allow visitors to view the original CV PDF");
  expect(html).toContain("Public CV access:");
  expect(html.includes('target="_blank"')).toBe(approved);
});

it.each([null, undefined])("does not offer approval without loaded active resume metadata", (active) => {
  const html = renderToStaticMarkup(createElement(ResumeDownload, { active }));
  expect(html).not.toContain('type="checkbox"');
  expect(html).not.toContain("/api/resume/download");
});

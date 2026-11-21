import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import ResumeDownload from "./resume-download";

const id = "11111111-1111-4111-8111-111111111111";

it.each([true, false])("shows saved consent %s and exposes a CV view only when approved", (approved) => {
  const html = renderToStaticMarkup(createElement(ResumeDownload, {
    active: { activeResumeId: id, filename: "original.pdf", approved },
  }));
  const checkbox = html.match(/<input[^>]*id="public-resume-download"[^>]*>/)?.[0];
  expect(html).toContain("View original CV");
  expect(checkbox).toBeDefined();
  expect(checkbox?.includes('checked=""')).toBe(approved);
  expect(html.includes(`/api/resume/download?ingestionId=${id}`)).toBe(approved);
  const link = html.match(/<a\b[^>]*>View approved CV<\/a>/)?.[0];
  expect(Boolean(link)).toBe(approved);
  if (approved) {
    expect(link).toContain('target="_blank"');
    expect(link).toContain('rel="noopener noreferrer"');
    expect(link).not.toMatch(/\sdownload(?:=|\s|>)/);
  }
});

it.each([null, undefined])("does not offer approval without loaded active resume metadata", (active) => {
  const html = renderToStaticMarkup(createElement(ResumeDownload, { active }));
  expect(html).not.toContain('type="checkbox"');
  expect(html).not.toContain("/api/resume/download");
});

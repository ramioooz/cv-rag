import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import type { PortfolioProfile } from "../../lib/portfolio/profile";
import ProfileEditor from "./profile-editor";
import ResumeReplacement from "./resume-replacement";
import type { ReplacementDraft } from "../../lib/resume/replacement";

it.each([
  { contact: { email: "public@example.com" }, approved: true },
  { contact: { url: "https://example.com/contact" }, approved: true },
  { contact: undefined, approved: false },
  { contact: {}, approved: false },
])("restores public contact approval from saved contact $contact", ({ contact, approved }) => {
  const profile: PortfolioProfile = {
    name: "Example Person", title: "Senior Engineer", portrait: "portraits/9bb861aa-757c-453a-afd1-8e1291ccdcdf/11111111-1111-4111-8111-111111111111.jpg", experience: [], projects: [], skills: [], contact,
  };
  const html = renderToStaticMarkup(createElement(ProfileEditor, {
    active: { status: "published", activeResumeId: "9bb861aa-757c-453a-afd1-8e1291ccdcdf", profile },
  }));
  expect(html).toContain('value="Example Person"');
  expect(html).toContain('value="Senior Engineer"');
  expect(html).toContain("Selected profile portrait");
  const checkbox = html.match(/<input[^>]*>\s*Include these contact details in the public profile/)?.[0];
  expect(checkbox).toBeDefined();
  expect(checkbox?.includes('checked=""')).toBe(approved);
  expect(html.includes('type="email"')).toBe(approved);
});

it("requires saving the complete candidate before publishing and keeps PDF approval off", () => {
  const draft: ReplacementDraft = {
    ingestionId: "11111111-1111-4111-8111-111111111111", filename: "candidate.pdf", expectedActiveIngestionId: null,
    revision: 0, reviewHash: "a".repeat(64), profile: { name: "Candidate", experience: [], projects: [], skills: [] },
    contactApproved: false, portraitChoice: { mode: "none" }, sourcePortrait: null, downloadApproved: false,
    status: "draft", receipt: null, chunks: [{ content: "Reviewed skills", metadata: { page: 1 } }],
  };
  const html = renderToStaticMarkup(createElement(ResumeReplacement, { initial: draft }));
  expect(html).toContain("Save replacement review");
  expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Approve and publish replacement<\/button>/);
  const consent = html.match(/<input[^>]*id="replacement-pdf-consent"[^>]*>/)?.[0];
  expect(consent).toBeDefined();
  expect(consent).not.toContain('checked=""');
  expect(html).not.toContain("Approve reviewed text and publish");
});

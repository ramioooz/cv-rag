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

it("keeps profile fields hidden until chunks are approved", () => {
  const draft: ReplacementDraft = {
    ingestionId: "11111111-1111-4111-8111-111111111111", filename: "candidate.pdf", expectedActiveIngestionId: null,
    revision: 0, reviewHash: "a".repeat(64), workflowStage: "prepared", profile: null,
    contactApproved: false, portraitChoice: { mode: "none" }, sourcePortrait: null, downloadApproved: false,
    status: "draft", receipt: null, chunks: [{ content: "Reviewed skills", metadata: { page: 1 } }],
  };
  const html = renderToStaticMarkup(createElement(ResumeReplacement, { initial: draft }));
  expect(html).toContain("Review and test CV chunks");
  expect(html).toContain("Test chat against this CV");
  expect(html).toContain("Approve chunks");
  expect(html).not.toContain("Update profile");
  expect(html).not.toContain('>Name</span>');
  expect(html).not.toContain("Publish replacement");
});

it("reveals profile entry after chunk approval and publishing only after profile approval", () => {
  const base: ReplacementDraft = {
    ingestionId: "11111111-1111-4111-8111-111111111111", filename: "candidate.pdf", expectedActiveIngestionId: null,
    revision: 1, reviewHash: "a".repeat(64), workflowStage: "chunks_approved", profile: null,
    contactApproved: false, portraitChoice: { mode: "none" }, sourcePortrait: null, downloadApproved: false,
    status: "draft", receipt: null, chunks: [{ content: "Reviewed skills", metadata: { page: 1 } }],
  };
  const afterChunkApproval = renderToStaticMarkup(createElement(ResumeReplacement, { initial: base }));
  expect(afterChunkApproval).toContain("Open profile review");
  expect(afterChunkApproval).not.toContain('>Name</span>');
  expect(afterChunkApproval).not.toContain("Publish replacement");

  const profile: ReplacementDraft = { ...base, workflowStage: "profile_draft", profile: { name: "Candidate", experience: [], projects: [], skills: [] } };
  const afterProfileSave = renderToStaticMarkup(createElement(ResumeReplacement, { initial: profile }));
  expect(afterProfileSave).toContain('>Name</span>');
  expect(afterProfileSave).toContain("Approve profile");
  expect(afterProfileSave).not.toContain("Publish replacement");

  const approved: ReplacementDraft = { ...profile, workflowStage: "profile_approved" };
  const afterProfileApproval = renderToStaticMarkup(createElement(ResumeReplacement, { initial: approved }));
  expect(afterProfileApproval).toContain("Publish replacement");
});

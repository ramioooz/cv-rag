import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import type { PortfolioProfile } from "../../lib/portfolio/profile";
import ProfileEditor from "./profile-editor";

it.each([
  { contact: { email: "public@example.com" }, approved: true },
  { contact: { url: "https://example.com/contact" }, approved: true },
  { contact: undefined, approved: false },
  { contact: {}, approved: false },
])("restores public contact approval from saved contact $contact", ({ contact, approved }) => {
  const profile: PortfolioProfile = {
    name: "Example Person", experience: [], projects: [], skills: [], contact,
  };
  const html = renderToStaticMarkup(createElement(ProfileEditor, {
    active: { status: "published", activeResumeId: "9bb861aa-757c-453a-afd1-8e1291ccdcdf", profile },
  }));
  const checkbox = html.match(/<input[^>]*>\s*Include these contact details in the public profile/)?.[0];
  expect(checkbox).toBeDefined();
  expect(checkbox?.includes('checked=""')).toBe(approved);
  expect(html.includes('type="email"')).toBe(approved);
});

it("renders prepared profile review without publishing controls", () => {
  const html = renderToStaticMarkup(createElement(ProfileEditor, {
    active: null, preparedIngestionId: "9bb861aa-757c-453a-afd1-8e1291ccdcdf",
  }));
  expect(html).toContain("Generate draft from approved chunks");
  expect(html).toContain("Professional title");
  expect(html).not.toContain("Approve and publish profile");
  expect(html).not.toContain("Could not load the profile");

  const generateButton = html.match(/<button([^>]*)>Generate draft from approved chunks<\/button>/)?.[1];
  const publishButton = html.match(/<button([^>]*)type="submit"([^>]*)>Save profile &amp; publish résumé<\/button>/);
  expect(generateButton).toBeDefined();
  expect(generateButton).not.toContain('disabled=""');
  expect(publishButton?.[0]).toContain("disabled=");
});

it("opens the approved CV viewer in a new tab using inline PDF delivery", () => {
  const profile: PortfolioProfile = { name: "Example Person", experience: [], projects: [], skills: [] };
  const html = renderToStaticMarkup(createElement(ProfileEditor, {
    active: { status: "published", activeResumeId: "9bb861aa-757c-453a-afd1-8e1291ccdcdf", profile },
    publicPdfApproved: true,
  }));

  expect(html).toContain('href="/api/resume/download?ingestionId=9bb861aa-757c-453a-afd1-8e1291ccdcdf&amp;disposition=inline" target="_blank"');
  expect(html).toContain(">View approved CV</a>");
});

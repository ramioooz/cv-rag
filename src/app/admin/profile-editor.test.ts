import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import type { PortfolioProfile } from "../../lib/portfolio/profile";
import ProfileEditor from "./profile-editor";

it("shows extracted public contact fields in the profile wizard without the visibility setting", () => {
  const profile: PortfolioProfile = {
    name: "Example Person", experience: [], projects: [], skills: [], contact: { email: "public@example.com" },
  };
  const html = renderToStaticMarkup(createElement(ProfileEditor, {
    active: { status: "published", activeResumeId: "9bb861aa-757c-453a-afd1-8e1291ccdcdf", profile },
  }));
  expect(html).toContain("Public contact details");
  expect(html).toContain("Public email");
  expect(html).toContain("Public phone");
  expect(html).toContain("Public contact URL (HTTPS)");
  expect(html).toContain("public@example.com");
  expect(html).not.toContain("Include these contact details in the public profile");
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

it("renders education records and the nested experience card color hierarchy", () => {
  const profile: PortfolioProfile = {
    name: "Maya Reed", experience: [{ role: "Producer", details: [{ kind: "bullet", text: "Led production" }] }],
    education: [{ qualification: "BA Media Production", institution: "Aster Arts College", period: "2017 - 2020" }],
    projects: [], skills: [],
  };
  const html = renderToStaticMarkup(createElement(ProfileEditor, {
    active: { status: "published", activeResumeId: "9bb861aa-757c-453a-afd1-8e1291ccdcdf", profile },
  }));
  expect(html).toContain("Education &amp; credentials");
  expect(html).toContain("BA Media Production");
  expect(html).toContain("bg-[#211e19]");
  expect(html.match(/border-\[#625847\] bg-\[#26231b\]/g)).toHaveLength(3);
  expect(html).not.toContain("bg-[#493b28]");
});

it("groups all experience details under one shared format control", () => {
  const html = renderToStaticMarkup(createElement(ProfileEditor, {
    active: { status: "published", activeResumeId: "9bb861aa-757c-453a-afd1-8e1291ccdcdf", profile: {
      name: "Maya Reed", experience: [{ role: "Charge Nurse", details: [
        { kind: "bullet", text: "Coordinates a nursing team." },
        { kind: "bullet", text: "Leads daily safety huddles." },
        { kind: "bullet", text: "Reviews handover records." },
      ] }], projects: [], skills: [],
    } },
  }));

  expect(html.match(/<span>Format<\/span>/g)).toHaveLength(1);
  expect(html).toContain('aria-label="Experience details"');
  expect(html).toContain("Coordinates a nursing team.");
  expect(html).toContain("Leads daily safety huddles.");
  expect(html).toContain("Reviews handover records.");
  expect(html).not.toContain("Add detail");
  expect(html).not.toContain("Remove detail");
});

it("renders each profile area as a titled parent fieldset", () => {
  const html = renderToStaticMarkup(createElement(ProfileEditor, {
    active: { status: "published", activeResumeId: "9bb861aa-757c-453a-afd1-8e1291ccdcdf", profile: {
      name: "Maya Reed", experience: [{ role: "Producer", details: [{ kind: "bullet", text: "Led production" }] }],
      education: [{ qualification: "BA Media Production" }], projects: [{ name: "Short film" }], skills: ["Editing"],
      contact: { email: "maya@example.com" },
    } },
  }));

  for (const title of ["Profile details", "Public contact details", "Experience", "Education &amp; credentials", "Projects", "Skills and Languages"]) {
    expect(html).toContain(`>${title}</legend>`);
  }
  expect(html).toContain("Skills and languages (one per line)");
  expect(html).toContain("border-[#504737] bg-[#211e19]");
  expect(html.match(/border-\[#625847\] bg-\[#26231b\]/g)).toHaveLength(4);
  expect(html).not.toContain("border-[#b18d50] bg-[#493b28]");
  expect(html).toContain('class="px-0 text-lg font-semibold text-[#ffe6a1]">Profile details</legend>');
  expect(html).toContain('class="px-2 text-sm font-semibold text-[#ffe6a1]">Project 1</legend>');
  expect(html).toContain("space-y-4 sm:space-y-5 rounded-lg border border-[#504737] bg-[#211e19] px-4 pb-4 sm:px-5 sm:pb-5");
});

it("keeps the CV access controls outside the profile editor", () => {
  const profile: PortfolioProfile = { name: "Example Person", experience: [], projects: [], skills: [] };
  const html = renderToStaticMarkup(createElement(ProfileEditor, {
    active: { status: "published", activeResumeId: "9bb861aa-757c-453a-afd1-8e1291ccdcdf", profile },
    publicPdfApproved: true,
  }));

  expect(html).not.toContain("/api/resume/download");
  expect(html).not.toContain("View approved CV");
});

it("keeps CV access and profile photo settings outside the profile editor", () => {
  const profile: PortfolioProfile = {
    name: "Example Person", experience: [], projects: [], skills: [],
    portrait: "portraits/9bb861aa-757c-453a-afd1-8e1291ccdcdf/11111111-1111-4111-8111-111111111111.jpg",
  };
  const html = renderToStaticMarkup(createElement(ProfileEditor, {
    active: { status: "published", activeResumeId: "9bb861aa-757c-453a-afd1-8e1291ccdcdf", profile },
    publicPdfApproved: true,
  }));

  expect(html).not.toContain("Allow visitors to view the original CV PDF");
  expect(html).not.toContain("Include a photo in the public profile");
  expect(html).not.toContain("public-cv-access");
  expect(html).not.toContain("View approved CV");
  expect(html).not.toContain("Profile photo");
  expect(html).not.toContain("Replace photo");
  expect(html).not.toContain("Upload photo");
  expect(html).not.toContain("Remove photo");
});

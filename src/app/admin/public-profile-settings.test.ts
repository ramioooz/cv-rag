import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import PublicProfileSettings from "./public-profile-settings";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const id = "11111111-1111-4111-8111-111111111111";
const portrait = `portraits/${id}/22222222-2222-4222-8222-222222222222.jpg`;

it("puts CV access and photo visibility in public profile settings", () => {
  const html = renderToStaticMarkup(createElement(PublicProfileSettings, {
    active: {
      status: "published", activeResumeId: id, portraitVisible: false, contactVisible: true,
      profile: { name: "Example Person", experience: [], projects: [], skills: [], portrait, contact: { email: "public@example.com" } },
    },
    download: { activeResumeId: id, filename: "resume.pdf", approved: true },
  }));

  expect(html).toContain("View original CV");
  expect(html).toContain("View approved CV");
  expect(html).toContain("Profile photo");
  expect(html).toContain("Replace photo");
  expect(html).toContain('accept="image/jpeg,image/png,image/webp"');
  expect(html).toContain("Show the profile photo on the public portfolio");
  expect(html).toContain("Public photo: Disabled");
  expect(html).toContain("disposition=inline");
  expect(html).toContain("Public contact");
  expect(html).toContain("Include these contact details in the public profile");
  expect(html).toContain("Edit contact details in the profile wizard.");
  expect(html).not.toContain("Public email");
  expect(html).not.toContain("Public phone");
  expect(html).not.toContain("Public contact URL (HTTPS)");
  expect(html).not.toContain("public@example.com");
});

it("does not expose photo controls before a profile is published", () => {
  const html = renderToStaticMarkup(createElement(PublicProfileSettings, {
    active: { status: "profile_pending", activeResumeId: id, profile: null, portraitVisible: false },
    download: null,
  }));

  expect(html).toContain("Approve and publish a résumé");
  expect(html).toContain("Publish a profile before managing its photo.");
  expect(html).toContain("Publish a profile before managing public contact details.");
  expect(html).not.toContain('id="public-profile-photo"');
  expect(html).not.toContain('type="file"');
});

it("allows uploading a photo after a profile is published, even when none is set", () => {
  const html = renderToStaticMarkup(createElement(PublicProfileSettings, {
    active: {
      status: "published", activeResumeId: id, portraitVisible: false,
      profile: { name: "Example Person", experience: [], projects: [], skills: [] },
    },
    download: { activeResumeId: id, filename: "resume.pdf", approved: true },
  }));

  expect(html).toContain("Upload photo");
  expect(html).toContain('type="file"');
  expect(html).not.toContain('id="public-profile-photo"');
});

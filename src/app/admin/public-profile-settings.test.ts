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
      status: "published", activeResumeId: id, portraitVisible: false,
      profile: { name: "Example Person", experience: [], projects: [], skills: [], portrait },
    },
    download: { activeResumeId: id, filename: "resume.pdf", approved: true },
  }));

  expect(html).toContain("View original CV");
  expect(html).toContain("View approved CV");
  expect(html).toContain("Profile photo");
  expect(html).toContain("Show the profile photo on the public portfolio");
  expect(html).toContain("Public photo: Disabled");
  expect(html).toContain("disposition=inline");
});

it("does not expose photo visibility before a published profile has a photo", () => {
  const html = renderToStaticMarkup(createElement(PublicProfileSettings, {
    active: { status: "profile_pending", activeResumeId: id, profile: null, portraitVisible: false },
    download: null,
  }));

  expect(html).toContain("Approve and publish a résumé");
  expect(html).toContain("Publish a profile with a photo");
  expect(html).not.toContain('id="public-profile-photo"');
});

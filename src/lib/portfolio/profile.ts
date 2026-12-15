import "server-only";
import { redactResumeText } from "../resume/redaction";
import { supabaseRequest } from "../supabase/server";
import { adminResponseError } from "../admin/error-detail";

export type ExperienceDetail = {
  kind: "paragraph" | "bullet" | "numbered";
  text: string;
};

export type EducationRecord = {
  qualification: string;
  institution?: string;
  period?: string;
  details?: string;
};

const contactFields = ["email", "phone", "location"] as const;
export type ContactField = typeof contactFields[number];
export type PublicContact = Partial<Record<ContactField, string>>;

export type PortfolioProfile = {
  name: string;
  title?: string;
  summary?: string;
  portrait?: string;
  experience: { role: string; organization?: string; period?: string; summary?: string; details?: ExperienceDetail[] }[];
  education?: EducationRecord[];
  projects: { name: string; description?: string; url?: string }[];
  skills: string[];
  contact?: PublicContact & { url?: string };
  publicContactFields?: ContactField[];
};

export type PortfolioDraft = Omit<PortfolioProfile, "name" | "portrait" | "publicContactFields"> & { name?: string };

export type ActivePortfolioProfile =
  | { status: "no_resume"; activeResumeId: null; profile: null; portraitVisible?: boolean; contactVisible?: boolean; repositoryLinkVisible?: boolean }
  | { status: "profile_pending"; activeResumeId: string; profile: null; portraitVisible?: boolean; contactVisible?: boolean; repositoryLinkVisible?: boolean }
  | { status: "published"; activeResumeId: string; profile: PortfolioProfile; portraitVisible?: boolean; contactVisible?: boolean; repositoryLinkVisible?: boolean };

export type ActiveResumeChunk = {
  content: string;
  metadata: { section?: string; page: number; slug: string };
};

export class PortfolioSettingsError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = "PortfolioSettingsError";
  }
}

function hasOnlyFields(value: unknown, fields: readonly string[]): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value)
    && Object.keys(value).every((key) => fields.includes(key)));
}

function isPublicText(value: unknown, limit: number): value is string {
  return typeof value === "string" && value.length <= limit && Boolean(value.trim())
    && !value.includes("\0") && redactResumeText(value).categories.length === 0;
}

function isOptionalText(value: unknown, limit: number) {
  return value === undefined || isPublicText(value, limit);
}

function isOptionalUrl(value: unknown) {
  if (value === undefined) return true;
  if (typeof value !== "string" || !/^https:\/\//i.test(value) || value.length > 2048
    || /[\s\p{Cc}]/u.test(value)) return false;
  const url = URL.parse(value);
  return url?.protocol === "https:" && !url.username && !url.password;
}

function isValidPhone(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 32
    || !/^\+?(?:[0-9]{1,3}[ .-]?)?(?:\([0-9]{1,5}\)|[0-9]+)(?:[ .-]?[0-9]+)*$/.test(value)) return false;
  const digits = value.replace(/\D/g, "");
  return digits.length >= 7 && digits.length <= 15;
}

function isExperience(value: unknown) {
  return hasOnlyFields(value, ["role", "organization", "period", "summary", "details"])
    && isPublicText(value.role, 160)
    && isOptionalText(value.organization, 160)
    && isOptionalText(value.period, 100)
    && isOptionalText(value.summary, 2000)
    && (value.details === undefined || (Array.isArray(value.details) && value.details.length <= 24
      && value.details.every((detail) => hasOnlyFields(detail, ["kind", "text"])
        && (detail.kind === "paragraph" || detail.kind === "bullet" || detail.kind === "numbered")
        && isPublicText(detail.text, 2000))));
}

function isProject(value: unknown) {
  return hasOnlyFields(value, ["name", "description", "url"])
    && isPublicText(value.name, 160)
    && isOptionalText(value.description, 2000)
    && isOptionalUrl(value.url);
}

function isEducation(value: unknown) {
  return hasOnlyFields(value, ["qualification", "institution", "period", "details"])
    && isPublicText(value.qualification, 160)
    && isOptionalText(value.institution, 160)
    && isOptionalText(value.period, 100)
    && isOptionalText(value.details, 2000);
}

function isPortfolioContact(value: unknown): value is PortfolioProfile["contact"] {
  return value === undefined || (hasOnlyFields(value, ["email", "phone", "url", "location"])
    && (value.email === undefined || (typeof value.email === "string" && value.email.length <= 254
      && /^[a-z0-9_+.-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(value.email)))
    && (value.phone === undefined || isValidPhone(value.phone))
    && isOptionalUrl(value.url)
    && (value.location === undefined || (typeof value.location === "string" && value.location.length <= 120
      && !/[\d\0]/u.test(value.location)
      && !/\b(?:address|street|st\.?|road|rd\.?|avenue|ave\.?|lane|ln\.?|drive|dr\.?|boulevard|blvd\.?|suite|apartment|apt\.?|unit|floor|building|p\.?o\.?\s*box|postcode|postal code|zip code)\b/i.test(value.location)
      && isPublicText(value.location, 120))));
}

const draftFields = ["name", "title", "summary", "experience", "education", "projects", "skills", "contact"];

function hasValidProfileFields(value: Record<string, unknown>) {
  return isOptionalText(value.title, 160)
    && isOptionalText(value.summary, 2000)
    && Array.isArray(value.experience) && value.experience.length <= 30 && value.experience.every(isExperience)
    && (value.education === undefined || (Array.isArray(value.education) && value.education.length <= 30 && value.education.every(isEducation)))
    && Array.isArray(value.projects) && value.projects.length <= 30 && value.projects.every(isProject)
    && Array.isArray(value.skills) && value.skills.length <= 80 && value.skills.every((skill) => isPublicText(skill, 80));
}

export function isPortfolioDraft(value: unknown): value is PortfolioDraft {
  return hasOnlyFields(value, draftFields) && isOptionalText(value.name, 120) && hasValidProfileFields(value) && isPortfolioContact(value.contact);
}

export function isPortfolioProfile(value: unknown): value is PortfolioProfile {
  return hasOnlyFields(value, [...draftFields, "publicContactFields", "portrait"]) && isPublicText(value.name, 120)
    && (value.portrait === undefined || isPortraitPath(value.portrait))
    && hasValidProfileFields(value) && isPortfolioContact(value.contact)
    && isPublicContactSelection(value.publicContactFields, value.contact);
}

function isPublicContactSelection(value: unknown, contact: PortfolioProfile["contact"]) {
  return value === undefined || (Array.isArray(value) && value.length <= contactFields.length
    && new Set(value).size === value.length
    && value.every(field => contactFields.some(key => key === field && Boolean(contact?.[key]))));
}

export function publicContactForProfile(profile: PortfolioProfile, legacyVisible = true): PublicContact {
  if (!profile.contact) return {};
  const allowed = profile.publicContactFields ?? (legacyVisible ? contactFields : []);
  const contact: PublicContact = {};
  for (const field of allowed) {
    const value = profile.contact[field];
    if (value) contact[field] = value;
  }
  return contact;
}

export function isPortraitPath(value: unknown): value is string {
  return typeof value === "string"
    && /^portraits\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\.jpg$/.test(value);
}

function profileRequest(name: string, body?: object, signal?: AbortSignal) {
  return supabaseRequest(`/rest/v1/rpc/${name}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body ?? {}),
    signal,
  });
}

export async function readActivePortfolioProfile(signal?: AbortSignal): Promise<ActivePortfolioProfile> {
  const response = await profileRequest("read_active_portfolio_profile", undefined, signal);
  if (!response.ok) throw new Error(await adminResponseError(response, "Could not load the portfolio profile."));
  const result: unknown = await response.json();
  if (hasOnlyFields(result, ["status", "activeResumeId", "profile", "portraitVisible", "contactVisible", "repositoryLinkVisible"])) {
    const { status, activeResumeId, profile, portraitVisible } = result;
    const contactVisible = result.contactVisible ?? true;
    const repositoryLinkVisible = result.repositoryLinkVisible ?? true;
    if (typeof portraitVisible !== "boolean" || typeof contactVisible !== "boolean" || typeof repositoryLinkVisible !== "boolean") {
      throw new Error("The portfolio profile returned an invalid result.");
    }
    if (status === "no_resume" && activeResumeId === null && profile === null) {
      return { status, activeResumeId, profile, portraitVisible, contactVisible, repositoryLinkVisible };
    }
    if (typeof activeResumeId === "string" && status === "profile_pending" && profile === null) {
      return { status, activeResumeId, profile, portraitVisible, contactVisible, repositoryLinkVisible };
    }
    if (typeof activeResumeId === "string" && status === "published" && isPortfolioProfile(profile)) {
      return { status, activeResumeId, profile, portraitVisible, contactVisible, repositoryLinkVisible };
    }
  }
  throw new Error("The portfolio profile returned an invalid result.");
}

export async function setActivePortfolioPortraitVisibility(ingestionId: string, visible: boolean): Promise<"saved" | "stale"> {
  const response = await profileRequest("set_active_portfolio_portrait_visibility", {
    p_ingestion_id: ingestionId,
    p_visible: visible,
  });
  if (response.status === 409) return "stale";
  if (!response.ok) {
    throw new PortfolioSettingsError(
      await adminResponseError(response, "Could not save photo visibility."),
      response.status === 400 ? 400 : 503,
    );
  }
  return "saved";
}

export async function setActivePortfolioRepositoryLinkVisibility(ingestionId: string, visible: boolean): Promise<"saved" | "stale"> {
  const response = await profileRequest("set_active_portfolio_repository_link_visibility", {
    p_ingestion_id: ingestionId,
    p_visible: visible,
  });
  if (response.status === 409) return "stale";
  if (!response.ok) {
    throw new PortfolioSettingsError(
      await adminResponseError(response, "Could not save the source repository link setting."),
      response.status === 400 ? 400 : 503,
    );
  }
  return "saved";
}

export async function readActiveResumeChunks(): Promise<ActiveResumeChunk[]> {
  const response = await profileRequest("read_active_resume_chunks");
  if (!response.ok) throw new Error(await adminResponseError(response, "Could not load the active résumé chunks."));
  const result: unknown = await response.json();
  if (!Array.isArray(result) || !result.every((chunk) => chunk && typeof chunk === "object"
    && typeof chunk.content === "string" && chunk.metadata && typeof chunk.metadata === "object" && !Array.isArray(chunk.metadata)
    && Number.isInteger(chunk.metadata.page) && typeof chunk.metadata.slug === "string"
    && (chunk.metadata.section === undefined || typeof chunk.metadata.section === "string"))) {
    throw new Error("The active résumé chunks returned an invalid result.");
  }
  return result as ActiveResumeChunk[];
}

export async function publishPortfolioProfile(ingestionId: string, profile: unknown, publicPdfApproved: boolean): Promise<"published" | "stale"> {
  if (!isPortfolioProfile(profile)) throw new Error("The portfolio profile contains invalid fields.");
  const encodedProfile = JSON.stringify(profile);
  if (Buffer.byteLength(encodedProfile, "utf8") > 64_000) throw new Error("The portfolio profile is too large.");
  const response = await profileRequest("publish_portfolio_profile_with_access", {
    p_ingestion_id: ingestionId,
    p_profile: profile,
    p_public_pdf_approved: publicPdfApproved,
  });
  if (response.status === 409) return "stale";
  if (!response.ok) throw new Error(await adminResponseError(response, "Could not publish the portfolio profile."));
  return "published";
}

export async function publishPreparedResumeWithProfile(ingestionId: string, profile: unknown, publicPdfApproved: boolean): Promise<number | "stale"> {
  if (!isPortfolioProfile(profile)) throw new Error("The portfolio profile contains invalid fields.");
  const encodedProfile = JSON.stringify(profile);
  if (Buffer.byteLength(encodedProfile, "utf8") > 64_000) throw new Error("The portfolio profile is too large.");
  const response = await profileRequest("publish_prepared_resume_with_profile_and_access", {
    p_ingestion_id: ingestionId,
    p_profile: profile,
    p_public_pdf_approved: publicPdfApproved,
  });
  if (response.status === 409) return "stale";
  if (!response.ok) {
    throw new Error(await adminResponseError(response, "Could not publish the résumé and profile."));
  }
  const result: unknown = await response.json().catch(() => null);
  if (!result || typeof result !== "object" || (result as Record<string, unknown>).status !== "published"
    || !Number.isInteger((result as Record<string, unknown>).chunkCount)) {
    throw new Error("The résumé and profile publication returned an invalid result.");
  }
  return (result as { chunkCount: number }).chunkCount;
}

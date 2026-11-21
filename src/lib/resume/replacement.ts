import "server-only";
import { createHash } from "node:crypto";
import { embedResumeChunks } from "../ai/embeddings";
import { ProviderQuotaError, ProviderUnavailableError } from "../ai/usage-limits";
import { readLimitedBody } from "../http/body";
import { isPortfolioDraft, isPortfolioProfile, isPortraitPath, type PortfolioDraft, type PortfolioProfile } from "../portfolio/profile";
import { hasInstructionOverride } from "../security/untrusted-text";
import { supabaseRequest } from "../supabase/server";
import { resumeIdPattern } from "./download";
import { redactResumeText } from "./redaction";

export type PortraitChoice = { mode: "keep" } | { mode: "upload"; path: string } | { mode: "none" };
export type ReplacementProfile = PortfolioDraft & { contact?: PortfolioProfile["contact"] };
export type ReplacementReceipt = {
  ingestionId: string; revision: number; reviewHash: string; chunkCount: number;
  profileStatus: "published"; downloadApproved: boolean; isCurrent: boolean;
};
export type ReplacementDraft = {
  ingestionId: string; filename: string; expectedActiveIngestionId: string | null; revision: number; reviewHash: string;
  workflowStage: "prepared" | "chunks_approved" | "profile_draft" | "profile_approved" | "published";
  profile: ReplacementProfile | null; contactApproved: boolean; portraitChoice: PortraitChoice; sourcePortrait: string | null;
  downloadApproved: boolean; status: "draft" | "publishing" | "published" | "stale";
  receipt: ReplacementReceipt | null; chunks: { content: string; metadata: Record<string, unknown> }[];
};
export type ReplacementChunksEdit = { expectedRevision: number; contents: string[] };
export type ReplacementProfileEdit = {
  expectedRevision: number; profile: ReplacementProfile; contactApproved: boolean;
  portraitChoice: PortraitChoice; downloadApproved: boolean;
};
export class ReplacementError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}
const conflict = () => new ReplacementError(409, "The replacement or live portfolio changed. Reload the review.");
const unavailable = () => new ReplacementError(503, "Replacement preparation is temporarily unavailable. Try again.");
const hashPattern = /^[a-f0-9]{64}$/;
const object = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === "object" && !Array.isArray(value));
const revision = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
const safeContent = (value: unknown): value is string => typeof value === "string" && Boolean(value.trim()) && value.length <= 16_384
  && !value.includes("\0") && !redactResumeText(value).categories.length && !hasInstructionOverride(value);

export function isReplacementProfile(value: unknown): value is ReplacementProfile {
  if (!object(value) || "portrait" in value || Buffer.byteLength(JSON.stringify(value)) > 65_536) return false;
  const { contact, ...profile } = value;
  return isPortfolioDraft(profile) && isPortfolioProfile({ ...profile, name: profile.name ?? "Draft", ...(contact !== undefined && { contact }) })
    && !hasInstructionOverride(JSON.stringify(profile));
}
function validPortrait(value: unknown, id: string, source: string | null = null): value is PortraitChoice {
  if (!object(value) || Object.keys(value).some(key => key !== "mode" && key !== "path")) return false;
  if (value.mode === "none") return !("path" in value);
  if (value.mode === "keep") return !("path" in value) && source !== null;
  return value.mode === "upload" && isPortraitPath(value.path) && value.path.startsWith(`portraits/${id}/`);
}
function parseReceipt(value: unknown, id: string): ReplacementReceipt {
  if (!object(value) || value.ingestionId !== id || !revision(value.revision) || typeof value.reviewHash !== "string" || !hashPattern.test(value.reviewHash)
      || !Number.isSafeInteger(value.chunkCount) || Number(value.chunkCount) < 1 || value.profileStatus !== "published"
      || typeof value.downloadApproved !== "boolean" || typeof value.isCurrent !== "boolean") throw unavailable();
  return value as ReplacementReceipt;
}
function parseDraft(value: unknown, id: string): ReplacementDraft {
  if (!object(value) || value.ingestionId !== id || typeof value.filename !== "string" || value.filename.length > 200
      || (value.expectedActiveIngestionId !== null && (typeof value.expectedActiveIngestionId !== "string" || !resumeIdPattern.test(value.expectedActiveIngestionId)))
      || !revision(value.revision) || typeof value.reviewHash !== "string" || !hashPattern.test(value.reviewHash)
      || !["prepared","chunks_approved","profile_draft","profile_approved","published"].includes(String(value.workflowStage))
      || (value.profile !== null && !isReplacementProfile(value.profile)) || typeof value.contactApproved !== "boolean" || typeof value.downloadApproved !== "boolean"
      || (value.sourcePortrait !== null && (!isPortraitPath(value.sourcePortrait) || !value.sourcePortrait.startsWith(`portraits/${value.expectedActiveIngestionId}/`)))
      || !validPortrait(value.portraitChoice,id,value.sourcePortrait as string | null)
      || !["draft","publishing","published","stale"].includes(String(value.status)) || !Array.isArray(value.chunks) || value.chunks.length > 2048) throw unavailable();
  const chunks = value.chunks.map(chunk => {
    if (!object(chunk) || !safeContent(chunk.content) || !object(chunk.metadata)) throw unavailable();
    const { page, section, slug } = chunk.metadata;
    return { content: chunk.content, metadata: {
      ...(Number.isSafeInteger(page) && Number(page) > 0 && { page }),
      ...(typeof section === "string" && section.length <= 200 && !hasInstructionOverride(section) && { section:redactResumeText(section).text }),
      ...(typeof slug === "string" && /^[a-z0-9-]+$/.test(slug) && { slug }),
    } };
  });
  if (hasInstructionOverride(chunks.map(chunk => chunk.content).join("\n")) || (value.status !== "published" && !chunks.length)) throw unavailable();
  const receipt = value.receipt === null ? null : parseReceipt(value.receipt,id);
  if ((value.status === "published") !== Boolean(receipt) || (receipt && (receipt.revision !== value.revision || receipt.reviewHash !== value.reviewHash))
      || (value.workflowStage === "prepared" || value.workflowStage === "chunks_approved" ? value.profile !== null : value.profile === null)) throw unavailable();
  return { ...value, chunks, receipt } as ReplacementDraft;
}
async function rpc(name: string, body: object, signal?: AbortSignal): Promise<unknown> {
  signal?.throwIfAborted();
  const response = await supabaseRequest(`/rest/v1/rpc/${name}`, {
    method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body),signal,
  });
  if (response.status === 409) throw conflict();
  if (response.status === 404) throw new ReplacementError(404,"Replacement draft not found.");
  if (response.status === 400) throw new ReplacementError(400,"Check the saved replacement fields and photo choices.");
  if (!response.ok) throw unavailable();
  try { return JSON.parse(new TextDecoder().decode(await readLimitedBody(response,2*1024*1024))); }
  catch { throw unavailable(); }
}
function checkId(id: string) { if (!resumeIdPattern.test(id)) throw new ReplacementError(400,"Select a valid prepared replacement."); }

export async function initializeResumeReplacement(id: string, signal?: AbortSignal): Promise<ReplacementDraft> {
  checkId(id);
  return parseDraft(await rpc("initialize_resume_replacement",{p_ingestion_id:id},signal),id);
}
export async function readResumeReplacement(id: string, signal?: AbortSignal): Promise<ReplacementDraft> {
  checkId(id);
  try { return parseDraft(await rpc("read_resume_replacement",{p_ingestion_id:id},signal),id); }
  catch (error) {
    if (error instanceof ReplacementError && error.status === 404) return initializeResumeReplacement(id,signal);
    throw error;
  }
}
export async function saveResumeReplacementChunks(id: string, edit: ReplacementChunksEdit, signal?: AbortSignal): Promise<ReplacementDraft> {
  checkId(id);
  if (!object(edit) || !revision(edit.expectedRevision) || !Array.isArray(edit.contents) || !edit.contents.length
      || !edit.contents.every(safeContent) || hasInstructionOverride(edit.contents.join("\n"))) {
    throw new ReplacementError(400,"Review valid, sanitized candidate chunks before saving.");
  }
  return parseDraft(await rpc("save_resume_replacement_chunks",{
    p_ingestion_id:id,p_expected_revision:edit.expectedRevision,p_contents:edit.contents,
  },signal),id);
}
export async function approveResumeReplacementChunks(id: string, expectedRevision: number, signal?: AbortSignal) {
  checkId(id);
  if (!revision(expectedRevision)) throw new ReplacementError(400,"Save the candidate chunks before approving them.");
  return parseDraft(await rpc("approve_resume_replacement_chunks",{p_ingestion_id:id,p_expected_revision:expectedRevision},signal),id);
}
export async function saveResumeReplacementProfile(id: string, edit: ReplacementProfileEdit, signal?: AbortSignal): Promise<ReplacementDraft> {
  checkId(id);
  if (!object(edit) || !revision(edit.expectedRevision) || !isReplacementProfile(edit.profile)
      || typeof edit.contactApproved !== "boolean" || typeof edit.downloadApproved !== "boolean"
      || !object(edit.portraitChoice) || !["none","keep","upload"].includes(String(edit.portraitChoice.mode))
      || (edit.portraitChoice.mode !== "keep" && !validPortrait(edit.portraitChoice,id))) {
    throw new ReplacementError(400,"Review valid profile fields and replacement photo before saving.");
  }
  return parseDraft(await rpc("save_resume_replacement_profile",{
    p_ingestion_id:id,p_expected_revision:edit.expectedRevision,p_profile:edit.profile,
    p_contact_approved:edit.contactApproved,p_portrait_choice:edit.portraitChoice,p_download_approved:edit.downloadApproved,
  },signal),id);
}
export async function approveResumeReplacementProfile(id: string, expectedRevision: number, signal?: AbortSignal) {
  checkId(id);
  if (!revision(expectedRevision)) throw new ReplacementError(400,"Save the profile review before approving it.");
  return parseDraft(await rpc("approve_resume_replacement_profile",{p_ingestion_id:id,p_expected_revision:expectedRevision},signal),id);
}
function storageUrl(bucket: "resumes" | "files", path: string) {
  return `/storage/v1/object/authenticated/${bucket}/${path.split("/").map(encodeURIComponent).join("/")}`;
}
async function checkStoredFile(bucket: "resumes" | "files", path: string, signal: AbortSignal, missing = false) {
  signal.throwIfAborted();
  const response = await supabaseRequest(storageUrl(bucket,path),{method:"HEAD",signal});
  if (missing && response.status === 404) return false;
  if (missing && response.status === 400) {
    const metadata = await supabaseRequest(`/storage/v1/object/info/${bucket}/${path}`, {signal});
    if (metadata.status === 400) {
      const detail: unknown = JSON.parse(new TextDecoder().decode(await readLimitedBody(metadata,4096)));
      if (object(detail) && detail.statusCode === "404" && detail.code === "NoSuchKey") return false;
    }
  }
  const length = Number(response.headers.get("content-length"));
  const expected = bucket === "resumes" ? "application/pdf" : "image/jpeg";
  if (!response.ok || response.headers.get("content-type")?.split(";")[0] !== expected || !Number.isSafeInteger(length) || length < 3 || length > 4*1024*1024) {
    throw new ReplacementError(503,"The candidate PDF or portrait is unavailable. The live portfolio was not changed.");
  }
  return true;
}
async function checkCandidatePdf(id: string, signal: AbortSignal) {
  const query = new URLSearchParams({select:"storage_path",id:`eq.${id}`});
  const response = await supabaseRequest(`/rest/v1/ingestion_attempts?${query}`,{signal});
  if (!response.ok) throw unavailable();
  const rows: unknown = await response.json();
  const row = Array.isArray(rows) && rows.length === 1 ? rows[0] : null;
  if (!object(row) || typeof row.storage_path !== "string" || row.storage_path.length > 512 || !/\.pdf$/i.test(row.storage_path)
      || !row.storage_path.split("/").every(part => /^[a-z0-9][a-z0-9._ -]*$/i.test(part))) throw unavailable();
  await checkStoredFile("resumes",row.storage_path,signal);
}
export async function prepareReplacementPortrait(draft: ReplacementDraft, signal: AbortSignal): Promise<string | null> {
  if (draft.portraitChoice.mode === "none") return null;
  if (draft.portraitChoice.mode === "upload") {
    await checkStoredFile("files",draft.portraitChoice.path,signal);
    return draft.portraitChoice.path;
  }
  if (!draft.sourcePortrait || !isPortraitPath(draft.sourcePortrait)) throw conflict();
  const digest = createHash("sha256").update(draft.ingestionId+"\0"+draft.sourcePortrait).digest("hex").slice(0,32);
  const copyId = `${digest.slice(0,8)}-${digest.slice(8,12)}-${digest.slice(12,16)}-${digest.slice(16,20)}-${digest.slice(20)}`;
  const path = `portraits/${draft.ingestionId}/${copyId}.jpg`;
  if (await checkStoredFile("files",path,signal,true)) return path;
  const source = await supabaseRequest(storageUrl("files",draft.sourcePortrait),{signal});
  if (!source.ok || source.headers.get("content-type")?.split(";")[0] !== "image/jpeg") throw unavailable();
  const bytes = await readLimitedBody(source,4*1024*1024);
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) throw unavailable();
  const copied = await supabaseRequest(`/storage/v1/object/files/${path}`,{
    method:"POST",headers:{"Content-Type":"image/jpeg"},body:bytes,signal,
  });
  if (!copied.ok) throw unavailable();
  await checkStoredFile("files",path,signal);
  return path;
}
function reviewedProfile(value: ReplacementProfile, contactApproved: boolean) {
  const { contact, ...profile } = value;
  return { ...profile, ...(contactApproved && contact && Object.keys(contact).length && {contact}) };
}
export async function publishResumeReplacement(id: string, expectedRevision: number, reviewHash: string, signal: AbortSignal): Promise<ReplacementReceipt | {status:"publishing"}> {
  checkId(id);signal.throwIfAborted();
  if (!revision(expectedRevision) || !hashPattern.test(reviewHash)) throw new ReplacementError(400,"Select an exact saved replacement review.");
  const draft = await readResumeReplacement(id,signal);
  if (draft.revision !== expectedRevision || draft.reviewHash !== reviewHash || draft.status === "stale") throw conflict();
  if (draft.receipt) return draft.receipt;
  if (draft.status === "publishing") return {status:"publishing"};
  if (draft.workflowStage !== "profile_approved" || !draft.profile || !isPortfolioProfile(reviewedProfile(draft.profile,draft.contactApproved))) throw new ReplacementError(400,"Approve a complete profile before publishing.");
  const claimed = await rpc("claim_resume_replacement",{p_ingestion_id:id,p_revision:expectedRevision,p_review_hash:reviewHash},signal);
  if (!object(claimed)) throw unavailable();
  if (claimed.status === "published") return parseReceipt(claimed.receipt,id);
  if (claimed.status === "publishing") return {status:"publishing"};
  if (claimed.status !== "claimed" || typeof claimed.leaseToken !== "string" || !resumeIdPattern.test(claimed.leaseToken)) throw unavailable();
  let activationAttempted = false;
  try {
    await checkCandidatePdf(id,signal);
    const portrait = await prepareReplacementPortrait(draft,signal);
    signal.throwIfAborted();
    let embeddings: number[][];
    try { embeddings = await embedResumeChunks(draft.chunks.map(chunk=>chunk.content),signal); }
    catch (error) {
      if (error instanceof ProviderQuotaError) {
        throw new ReplacementError(429, "The shared embedding allowance is temporarily exhausted. Wait for its cooldown, then try again. The live CV was not changed.");
      }
      if (error instanceof ProviderUnavailableError && error.message === "Configure explicit model request budgets.") {
        throw new ReplacementError(503, "Embedding request limits are not configured for this environment. Set the shared embedding RPM and RPD limits, then try again. The live CV was not changed.");
      }
      if (signal.aborted) throw new ReplacementError(503, "Embedding preparation timed out or was cancelled. The live CV was not changed.");
      throw new ReplacementError(502, "The embedding service could not prepare this CV. Check its configuration or availability, then try again. The live CV was not changed.");
    }
    signal.throwIfAborted();
    activationAttempted = true;
    return parseReceipt(await rpc("publish_resume_replacement",{
      p_ingestion_id:id,p_revision:expectedRevision,p_review_hash:reviewHash,p_lease_token:claimed.leaseToken,
      p_embeddings:embeddings,p_portrait_path:portrait,
    },signal),id);
  } catch (error) {
    if (!activationAttempted) {
      try { await rpc("release_resume_replacement_claim",{p_ingestion_id:id,p_lease_token:claimed.leaseToken,p_error_summary:"Replacement preparation did not complete."},AbortSignal.timeout(3000)); }
      catch { /* An unconfirmed claim expires before another explicit attempt. */ }
      if (error instanceof ReplacementError) throw error;
      throw new ReplacementError(503,"Could not prepare the replacement. The live portfolio was not changed.");
    }
    if (error instanceof ReplacementError && error.status === 409) throw error;
    throw new ReplacementError(503,"Publication status is uncertain. Check replacement status before trying again.");
  }
}

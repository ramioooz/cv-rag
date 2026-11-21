import "server-only";
import { supabaseRequest } from "../supabase/server";

export type ResumeDownloadState = {
  activeResumeId: string;
  filename: string;
  approved: boolean;
};

export type ActiveResumeDownload = ResumeDownloadState & { storagePath: string | null };

export const resumeIdPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function validPath(value: unknown): value is string | null {
  return value === null || (typeof value === "string" && value.length <= 512 && /\.pdf$/i.test(value)
    && value.split("/").every((part) => /^[a-z0-9][a-z0-9._ -]*$/i.test(part)));
}

export async function readActiveResumeDownload(): Promise<ActiveResumeDownload | null> {
  const response = await supabaseRequest("/rest/v1/rpc/read_active_resume_download", { method: "POST" });
  if (!response.ok) throw new Error("Could not read resume download approval.");
  return parseActiveResumeDownload(await response.json());
}

export function parseActiveResumeDownload(value: unknown): ActiveResumeDownload | null {
  if (value === null) return null;
  if (!value || typeof value !== "object" || !("activeResumeId" in value) || !("filename" in value) || !("approved" in value) || !("storagePath" in value) || typeof value.activeResumeId !== "string" || !resumeIdPattern.test(value.activeResumeId)
    || typeof value.filename !== "string" || typeof value.approved !== "boolean" || !validPath(value.storagePath)) {
    throw new Error("Resume download approval returned an invalid result.");
  }
  return { activeResumeId: value.activeResumeId, filename: value.filename, approved: value.approved, storagePath: value.storagePath };
}

export async function setResumeDownloadConsent(ingestionId: string, approved: boolean): Promise<"saved" | "stale"> {
  const response = await supabaseRequest("/rest/v1/rpc/set_resume_download_consent", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ p_ingestion_id: ingestionId, p_approved: approved }),
  });
  if (response.status === 409) return "stale";
  if (!response.ok) throw new Error("Could not save resume download approval.");
  return "saved";
}

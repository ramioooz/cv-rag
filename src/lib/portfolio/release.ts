import "server-only";
import { parseActivePortfolioProfile, type ActivePortfolioProfile } from "./profile";
import { parseActiveResumeDownload, type ActiveResumeDownload } from "../resume/download";
import { readLimitedBody } from "../http/body";
import { supabaseRequest } from "../supabase/server";

export type PortfolioRelease = { state: ActivePortfolioProfile; download: ActiveResumeDownload | null };
export async function readActivePortfolioRelease(signal?: AbortSignal): Promise<PortfolioRelease> {
  const response = await supabaseRequest("/rest/v1/rpc/read_active_portfolio_release", {
    method: "POST", signal: AbortSignal.any([...(signal ? [signal] : []), AbortSignal.timeout(5000)]),
  });
  if (!response.ok) throw new Error("Could not read the published portfolio.");
  const value: unknown = JSON.parse(new TextDecoder().decode(await readLimitedBody(response, 256 * 1024)));
  if (!value || typeof value !== "object" || !("state" in value) || !("download" in value)) throw new Error("Invalid published portfolio.");
  const state = parseActivePortfolioProfile(value.state);
  const download = parseActiveResumeDownload(value.download);
  if (state.activeResumeId !== (download?.activeResumeId ?? null)) throw new Error("Inconsistent published portfolio.");
  return { state, download };
}

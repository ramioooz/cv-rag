import "server-only";
import { unstable_cache } from "next/cache";
import { supabaseRequest } from "../supabase/server";
import { defaultTypography, isTypographyPreset, type TypographyPreset } from "./presets";

export const typographyTag = "site-typography";
export async function readTypography(): Promise<TypographyPreset> {
  const response = await supabaseRequest("/rest/v1/site_typography_settings?select=preset&id=eq.true", {
    signal: AbortSignal.timeout(3000),
  });
  if (!response.ok) throw new Error("Could not load typography settings.");
  const rows: unknown = await response.json();
  if (!Array.isArray(rows)) throw new Error("Invalid typography settings response.");
  if (rows.length === 0) return defaultTypography;
  if (rows.length !== 1 || !isTypographyPreset(rows[0]?.preset)) throw new Error("Invalid typography preset.");
  return rows[0].preset;
}

const cachedTypography = unstable_cache(readTypography, [typographyTag], { tags: [typographyTag], revalidate: 300 });
export async function getSiteTypography(): Promise<TypographyPreset> {
  try {
    return await cachedTypography();
  } catch {
    return defaultTypography;
  }
}

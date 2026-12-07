import { createHmac } from "node:crypto";
import { trustedClientAddress } from "../chat/client-id";

const rotationWindowMs = 30 * 24 * 60 * 60 * 1000;
const isoCountry = /^[A-Z]{2}$/;

export type PublicRequestIdentity = {
  sourceKey: string | null;
  countryCode: string;
  environment: "development" | "production";
};

export function publicRequestIdentity(headers: Headers, hostname: string, now = Date.now()): PublicRequestIdentity {
  const local = process.env.NODE_ENV === "development"
    || hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]";
  let sourceKey: string | null = null;
  try {
    const salt = process.env.IP_HASH_SALT;
    if (salt && Buffer.byteLength(salt) >= 32) {
      const address = local ? "local-development" : trustedClientAddress(headers);
      const window = Math.floor(now / rotationWindowMs);
      sourceKey = createHmac("sha256", salt)
        .update(`portfolio-analytics-source:v1:${window}:${address}`)
        .digest("hex");
    }
  } catch { /* Missing or invalid trusted IP metadata leaves the request ungrouped. */ }

  const countryHeader = process.env.VERCEL === "1" ? headers.get("x-vercel-ip-country")?.toUpperCase() : null;
  const countryCode = local ? "LOCALHOST" : countryHeader && isoCountry.test(countryHeader) ? countryHeader : "UNKNOWN";
  return { sourceKey, countryCode, environment: local ? "development" : "production" };
}

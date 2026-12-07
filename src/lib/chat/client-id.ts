import { createHmac } from "node:crypto";
import { isIP } from "node:net";

function normalizeAddress(address: string): string {
  if (isIP(address) === 4) return address;
  if (address.includes("%") || isIP(address) !== 6) {
    throw new Error("A single trusted client IP address is required.");
  }

  const canonical = new URL(`http://[${address}]/`).hostname.slice(1, -1);
  const mapped = /^::ffff:([a-f0-9]+):([a-f0-9]+)$/.exec(canonical);
  if (!mapped) return canonical;

  const high = Number.parseInt(mapped[1], 16);
  const low = Number.parseInt(mapped[2], 16);
  return [high >> 8, high & 255, low >> 8, low & 255].join(".");
}

export function chatClientId(headers: Headers): string {
  const address = trustedClientAddress(headers);
  const salt = process.env.IP_HASH_SALT;
  if (!salt || Buffer.byteLength(salt) < 32) {
    throw new Error("IP_HASH_SALT must contain at least 32 bytes.");
  }

  return createHmac("sha256", salt).update(`chat-ip:v1:${address}`).digest("hex");
}

export function trustedClientAddress(headers: Headers): string {
  const trustedHeader = process.env.VERCEL === "1"
    ? "x-vercel-forwarded-for"
    : process.env.CHAT_TRUSTED_IP_HEADER?.trim();

  if (!trustedHeader && process.env.NODE_ENV !== "development") {
    throw new Error("Configure a trusted client IP header before enabling chat.");
  }

  return trustedHeader ? normalizeAddress(headers.get(trustedHeader) ?? "") : "local-development";
}

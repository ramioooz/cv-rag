import type { PortfolioProfile } from "./profile";

const sectionHeading = /^(?:about(?: me)?|(?:professional |career |work )?summary|profile|objective|(?:(?:professional|work|relevant) )?experience|employment(?: history)?|education|(?:technical |core )?skills|technologies|projects|certifications?(?: (?:&|and) licenses)?|awards|publications|languages|interests|contact(?: details| information)?|personal details)\s*:?[ \t]*$/i;
const emailPattern = /[\p{L}\d_%+.-]+@[\p{L}\d-]+(?:\.[\p{L}\d-]+)+/u;
const phonePattern = /(?<![\p{L}\d])(?:\+?\d|\(\d)[\d ().-]{6,24}\d(?![\p{L}\d])/u;
const urlPattern = /(?:https?:\/\/|www\.)[^\s<>"'|]+/giu;

function contactSection(content: string) {
  const lines = content.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const start = lines.findIndex(line => /^(?:contact(?: details| information)?|personal details)\s*:?$/i.test(line));
  if (start < 0) return "";
  const selected = [lines[start]];
  for (const line of lines.slice(start + 1)) {
    if (sectionHeading.test(line)) break;
    selected.push(line);
  }
  return selected.join("\n");
}

/** Extract only explicit contact lines from the résumé's CONTACT section. */
export function extractResumeContact(contents: readonly string[]): NonNullable<PortfolioProfile["contact"]> {
  const source = contents.map(contactSection).filter(Boolean).join("\n");
  const email = source.match(emailPattern)?.[0];
  const phoneMatch = source.match(phonePattern)?.[0];
  const phoneDigits = phoneMatch?.replace(/\D/g, "") ?? "";
  const phone = phoneMatch && phoneDigits.length >= 8 && phoneDigits.length <= 15 ? phoneMatch.trim() : undefined;
  const url = source.match(urlPattern)?.[0]?.replace(/[),.;]+$/u, "");
  const normalizedUrl = url ? (url.toLowerCase().startsWith("www.") ? `https://${url}` : url) : undefined;
  return {
    ...(email && { email }),
    ...(phone && { phone }),
    ...(normalizedUrl && { url: normalizedUrl }),
  };
}

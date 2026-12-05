import type { PortfolioProfile } from "./profile";

const sectionHeading = /^(?:about(?: me)?|(?:professional |career |work )?summary|profile|objective|(?:(?:professional|work|relevant) )?experience|employment(?: history)?|education|(?:technical |core )?skills|technologies|projects|certifications?(?: (?:&|and) licenses)?|awards|publications|languages|interests|contact(?: details| information)?|personal details)\s*:?[ \t]*$/i;
const emailPattern = /[\p{L}\d_%+.-]+@[\p{L}\d-]+(?:\.[\p{L}\d-]+)+/u;
const phonePattern = /(?<![\p{L}\d])(?:\+?\d|\(\d)[\d ().-]{6,24}\d(?![\p{L}\d])/u;
const urlPattern = /(?:https?:\/\/|www\.)[^\s<>"'|]+|(?<![\p{L}\d@])(?:[a-z\d](?:[a-z\d-]*[a-z\d])?\.)+[a-z]{2,}(?:\/[^\s<>"'|]*)?/giu;
const locationLinePattern = /^(?:location|city|based in|address)\s*[:–-]\s*(.+)$/i;
const residentialAddressPattern = /[\d\0]|\b(?:street|st\.?|road|rd\.?|avenue|ave\.?|lane|ln\.?|drive|dr\.?|boulevard|blvd\.?|suite|apartment|apt\.?|unit|floor|building|p\.?o\.?\s*box|postcode|postal code|zip code)\b/i;

function contactSections(content: string, includeHeader: boolean) {
  const lines = content.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const selected: string[] = [];
  const contactHeading = /^(?:contact(?: details| information)?|personal details)\s*:?$/i;
  const firstHeading = lines.findIndex(line => sectionHeading.test(line));
  if (firstHeading > 0) selected.push(...lines.slice(0, firstHeading));
  else if (firstHeading < 0 && includeHeader) selected.push(...lines.slice(0, 5));
  for (let index = 0; index < lines.length; index += 1) {
    if (!contactHeading.test(lines[index])) continue;
    selected.push(lines[index]);
    for (const line of lines.slice(index + 1)) {
      if (sectionHeading.test(line)) break;
      selected.push(line);
    }
  }
  return selected.join("\n");
}

/** Extract only explicit contact lines from the résumé's CONTACT section. */
export function extractResumeContact(contents: readonly string[]): NonNullable<PortfolioProfile["contact"]> {
  const source = contents.map((content, index) => contactSections(content, index === 0)).filter(Boolean).join("\n");
  const email = source.match(emailPattern)?.[0];
  const phoneMatch = source.match(phonePattern)?.[0];
  const phoneDigits = phoneMatch?.replace(/\D/g, "") ?? "";
  const phone = phoneMatch && phoneDigits.length >= 8 && phoneDigits.length <= 15 ? phoneMatch.trim() : undefined;
  const withoutEmail = source.replace(emailPattern, " ");
  const url = withoutEmail.match(urlPattern)?.[0]?.replace(/[),.;]+$/u, "");
  const normalizedUrl = url && !/^https?:\/\//i.test(url) ? `https://${url}` : url;
  const location = source.split(/\r?\n/).map((line) => line.trim()).flatMap((line) => {
    const match = line.match(locationLinePattern);
    if (!match) return [];
    const candidate = match[1].split(/[|•]/, 1)[0].trim().replace(/[.,;]+$/u, "");
    return candidate && candidate.length <= 120 && !residentialAddressPattern.test(candidate) ? [candidate] : [];
  })[0];
  return {
    ...(email && { email }),
    ...(phone && { phone }),
    ...(normalizedUrl && { url: normalizedUrl }),
    ...(location && { location }),
  };
}

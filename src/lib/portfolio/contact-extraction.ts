import type { PortfolioProfile } from "./profile";

const sectionHeading = /^(?:about(?: me)?|(?:professional |career |work )?summary|profile|objective|(?:(?:professional|work|relevant) )?experience|employment(?: history)?|education|(?:technical |core )?skills|technologies|projects|certifications?(?: (?:&|and) licenses)?|awards|publications|languages|interests|contact(?: details| information)?|personal details)\s*:?[ \t]*$/i;
const emailPattern = /[\p{L}\d_%+.-]+@[\p{L}\d-]+(?:\.[\p{L}\d-]+)+/u;
const phonePattern = /(?<![\p{L}\d])(?:\+?\d|\(\d)[\d ().-]{6,24}\d(?![\p{L}\d])/u;
const urlPattern = /(?:https?:\/\/|www\.)[^\s<>"'|]+|(?<![\p{L}\d@])(?:[a-z\d](?:[a-z\d-]*[a-z\d])?\.)+[a-z]{2,}(?:\/[^\s<>"'|]*)?/giu;
const urlContactPattern = /(?:https?:\/\/|www\.)[^\s<>"'|]+|(?<![\p{L}\d@])(?:[a-z\d](?:[a-z\d-]*[a-z\d])?\.)+[a-z]{2,}/iu;
const locationLinePattern = /^(?:location|city|based in|address)\s*[:–-]\s*(.+)$/i;
const residentialAddressPattern = /[\d\0]|\b(?:street|st\.?|road|rd\.?|avenue|ave\.?|lane|ln\.?|drive|dr\.?|boulevard|blvd\.?|suite|apartment|apt\.?|unit|floor|building|p\.?o\.?\s*box|postcode|postal code|zip code)\b/i;

function isContactSegment(segment: string) {
  if (emailPattern.test(segment) || urlContactPattern.test(segment)) return true;
  const phone = segment.match(phonePattern)?.[0];
  const digits = phone?.replace(/\D/g, "") ?? "";
  return digits.length >= 8 && digits.length <= 15;
}

function joinWrappedEmailLines(value: string) {
  const lines = value.split(/\r?\n/u);
  for (let index = 0; index < lines.length - 1; index += 1) {
    const current = lines[index].trim();
    const next = lines[index + 1].trim();
    if (emailPattern.test(current) && /^[\p{L}\d]$/u.test(next)) {
      lines[index] = current + next;
      lines.splice(index + 1, 1);
    }
  }
  return lines.join("\n");
}

function safeLocation(candidate: string | undefined) {
  const location = candidate?.trim().replace(/^[,;:\s]+|[,;:\s]+$/gu, "");
  return location && location.length >= 2 && location.length <= 120
    && !residentialAddressPattern.test(location) ? location : undefined;
}

function normalizeSectionHeading(line: string) {
  const words = line.trim().split(/\s{2,}/u);
  if (words.every((word) => /^(?:[A-Z]\s+){1,}[A-Z]$/u.test(word))) {
    return words.map((word) => word.replace(/\s+/gu, "")).join(" ");
  }
  return line.trim();
}

function contactSections(content: string, includeHeader: boolean) {
  const lines = content.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const selected: string[] = [];
  const contactHeading = /^(?:contact(?: details| information)?|personal details)\s*:?$/i;
  const normalizedHeadings = lines.map(normalizeSectionHeading);
  const firstHeading = normalizedHeadings.findIndex(line => sectionHeading.test(line));
  if (firstHeading > 0) selected.push(...lines.slice(0, firstHeading));
  else if (firstHeading < 0 && includeHeader) selected.push(...lines.slice(0, 5));
  for (let index = 0; index < lines.length; index += 1) {
    if (!contactHeading.test(normalizedHeadings[index])) continue;
    selected.push(lines[index]);
    for (let following = index + 1; following < lines.length; following += 1) {
      if (sectionHeading.test(normalizedHeadings[following])) break;
      selected.push(lines[following]);
    }
  }
  return selected.join("\n");
}

/** Extract contact details from the résumé header and CONTACT section. */
export function extractResumeContact(contents: readonly string[]): NonNullable<PortfolioProfile["contact"]> {
  const source = contents.map((content, index) => joinWrappedEmailLines(contactSections(content, index === 0)))
    .filter(Boolean).join("\n");
  const email = source.match(emailPattern)?.[0];
  const phoneMatch = source.match(phonePattern)?.[0];
  const phoneDigits = phoneMatch?.replace(/\D/g, "") ?? "";
  const phone = phoneMatch && phoneDigits.length >= 8 && phoneDigits.length <= 15 ? phoneMatch.trim() : undefined;
  const withoutEmail = source.replace(emailPattern, " ");
  const url = withoutEmail.match(urlPattern)?.[0]?.replace(/[),.;]+$/u, "");
  const normalizedUrl = url && !/^https?:\/\//i.test(url) ? `https://${url}` : url;
  const locationLines = source.split(/\r?\n/).map((line) => line.trim());
  let location: string | undefined;
  let contactLineHasLocationCandidate = false;
  for (const line of locationLines) {
    const match = line.match(locationLinePattern);
    if (match) {
      contactLineHasLocationCandidate = true;
      const candidate = match[1].split(/[|•]/, 1)[0];
      const safe = safeLocation(candidate);
      if (safe) {
        location = safe;
        break;
      }
      continue;
    }

    const segments = line.split(/[|•]/).map((segment) => segment.trim());
    if (segments.length < 2 || !segments.some(isContactSegment)) continue;
    const candidate = segments.find((segment) => !isContactSegment(segment));
    if (candidate) {
      contactLineHasLocationCandidate = true;
      const safe = safeLocation(candidate);
      if (safe) {
        location = safe;
        break;
      }
    }
  }
  if (!location && !contactLineHasLocationCandidate) {
    location = locationLines.flatMap((line, index) => {
      if (isContactSegment(line) || sectionHeading.test(normalizeSectionHeading(line))) return [];
      const nearbyContact = locationLines.slice(Math.max(0, index - 1), index)
        .concat(locationLines.slice(index + 1, index + 2)).some(isContactSegment);
      if (!nearbyContact) return [];
      const safe = safeLocation(line);
      return safe ? [safe] : [];
    })[0];
  }
  return {
    ...(email && { email }),
    ...(phone && { phone }),
    ...(normalizedUrl && { url: normalizedUrl }),
    ...(location && { location }),
  };
}

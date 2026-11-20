type ResumeChunk = {
  content: string;
  metadata: { section?: string; page: number; slug: string };
};

type SourceLine = { text: string; page: number };
type Entry = { section?: string; header?: SourceLine; lines: SourceLine[] };
type Word = { text: string; page: number; separator: string; boundary: boolean };

const sectionHeading = /^(?:about(?: me)?|(?:professional |career |work )?summary|profile|objective|(?:(?:professional|work|relevant) )?experience|employment(?: history)?|education|(?:technical |core )?skills|technologies|(?:selected |personal )?projects|certifications?(?: (?:&|and) licenses)?|awards|publications|(?:volunteer|volunteering)(?: experience)?|languages|interests|contact)$/i;
const bullet = /^(?:[•●▪◦*]|-)\s+/;
const dateRange = /\b(?:19|20)\d{2}\s*(?:[-–—]|\bto\b)\s*(?:(?:[a-z]{3,9}\.?\s+)?(?:19|20)\d{2}|present|current|now)\b/i;
const maxWords = 400;
const overlapWords = 20;
const extraHeadings = ["CLINICAL PROFILE", "TEACHING PROFILE", "CLINICAL SKILLS", "CLINICAL CAPABILITIES", "TECHNICAL CAPABILITIES", "CAPABILITIES", "CURRENT APPOINTMENT", "EARLIER APPOINTMENTS", "RELEVANT APPOINTMENTS", "REGISTRATION & EDUCATION", "SELECTED WORK", "SELECTED OUTCOMES", "PROFESSIONAL DEVELOPMENT", "PROFESSIONAL LEARNING", "QUALITY IMPROVEMENT", "COMMUNITY CONTRIBUTION", "LANGUAGES & WORKING STYLE"];
const commonHeadings = ["PROFILE", "SUMMARY", "PROFESSIONAL SUMMARY", "WORK EXPERIENCE", "EXPERIENCE", "EMPLOYMENT HISTORY", "EDUCATION", "SKILLS", "LANGUAGES", "CONTACT", "PROJECTS"];
function normalizeHeading(value: string) {
  const compact = value.replace(/\s+/g, "").toLowerCase();
  const known = [...commonHeadings, ...extraHeadings].find(heading => heading.replace(/\s+/g, "").toLowerCase() === compact);
  return known && !sectionHeading.test(value) ? known : value;
}
function identityLine(text: string) {
  return Boolean(text) && !bullet.test(text) && text.split(/\s+/).length <= 24 && !/[.;]$/.test(text)
    && (text.includes("|") || /\bproject\)\s*$/i.test(text) || /^(?:BA|BSc|BEng|BEd|MA|MSc|MBA|PhD|Bachelor|Master|Doctor)\b/i.test(text)
      || /\b(engineer|developer|analyst|associate|nurse|teacher|coordinator|producer|editor|manager|director|consultant|specialist|technician|officer|hospital|university|college|studio|services|solutions|group)\b/i.test(text));
}

function readEntries(pages: readonly string[]): Entry[] {
  const entries: Entry[] = [];
  let entry: Entry = { lines: [] };

  function finish() {
    if (entry.header || entry.lines.some(({ text }) => text)) entries.push(entry);
  }

  for (const [index, page] of pages.entries()) {
    for (const rawLine of page.split(/\r?\n/)) {
      const text = rawLine.replace(/[\t\u00a0 ]+/g, " ").trim();
      const heading = normalizeHeading(text.replace(/:$/, "").trimEnd());
      const line = { text, page: index + 1 };

      if (sectionHeading.test(heading) || extraHeadings.includes(heading)) {
        finish();
        entry = { section: heading, lines: [] };
      } else if (!bullet.test(text) && text.split(" ").length <= 30 && dateRange.test(text)) {
        const identity: SourceLine[] = [];
        const previousIdentity = entry.lines.findLast(item => item.text)?.text ?? "";
        if (/\bproject\)\s*$/i.test(previousIdentity) || /^(?:(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?\s+)?(?:19|20)\d{2}\b/i.test(text)) {
          while (entry.lines.length && !entry.lines.at(-1)!.text) entry.lines.pop();
          const employer = entry.lines.at(-1)?.text ?? "";
          const role = entry.lines.at(-2)?.text ?? "";
          if (identityLine(role) && employer && employer.split(/\s+/).length <= 12 && !bullet.test(employer)
              && !/[!?;]/.test(employer) && (!/\.$/.test(employer) || /\b(?:inc|ltd|co|corp)\.$/i.test(employer))) {
            identity.unshift(...entry.lines.splice(-2));
          }
          while (identity.length < 2 && entry.lines.length && identityLine(entry.lines.at(-1)!.text)) identity.unshift(entry.lines.pop()!);
        }
        finish();
        entry = { section: entry.section, header: { text: [...identity.map(item => item.text), text].join("\n"), page: identity[0]?.page ?? line.page }, lines: [] };
      } else if (entry.header && entry.lines.every(item => !item.text) && identityLine(text)) {
        entry.header.text += "\n" + text;
      } else {
        entry.lines.push(line);
      }
    }
  }
  finish();
  return entries;
}

function readWords(lines: SourceLine[]): Word[] {
  const words: Word[] = [];
  let blank = false;
  for (const { text, page } of lines) {
    if (!text) {
      blank = true;
      continue;
    }
    for (const [index, word] of text.split(" ").entries()) {
      words.push({
        text: word,
        page,
        separator: index ? " " : blank ? "\n\n" : "\n",
        boundary: index === 0 && (blank || bullet.test(text)),
      });
    }
    blank = false;
  }
  return words;
}

export function chunkResumePages(pages: readonly string[]): ResumeChunk[] {
  const chunks: ResumeChunk[] = [];
  for (const { section, header, lines } of readEntries(pages)) {
    const prefix = [section, header?.text].filter(Boolean).join("\n");
    const capacity = maxWords - (prefix ? prefix.split(/\s+/).length : 0);
    const words = readWords(lines);
    const slug = section?.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/-$/, "") ?? "resume";

    for (let start = 0; start < words.length || (start === 0 && header);) {
      let end = Math.min(start + capacity, words.length);
      if (end < words.length) {
        // Prefer a nearby paragraph or bullet break over cutting a sentence.
        for (let candidate = end; candidate > start + capacity - 60; candidate--) {
          if (words[candidate].boundary) {
            end = candidate;
            break;
          }
        }
      }

      const body = words.slice(start, end)
        .map(({ text, separator }, index) => index ? separator + text : text)
        .join("");
      chunks.push({
        content: [prefix, body].filter(Boolean).join("\n\n"),
        metadata: {
          ...(section && { section }),
          page: (start === 0 ? header?.page : undefined) ?? words[start].page,
          slug: `${slug}-${chunks.length + 1}`,
        },
      });
      if (end === words.length) break;
      start = end - overlapWords;
    }
  }
  if (!chunks.length) throw new Error("No resume text found. Upload a PDF with selectable text.");
  return chunks;
}

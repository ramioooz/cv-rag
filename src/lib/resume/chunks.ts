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

function readEntries(pages: readonly string[]): Entry[] {
  const entries: Entry[] = [];
  let entry: Entry = { lines: [] };

  function finish() {
    if (entry.header || entry.lines.some(({ text }) => text)) entries.push(entry);
  }

  for (const [index, page] of pages.entries()) {
    for (const rawLine of page.split(/\r?\n/)) {
      const text = rawLine.replace(/[\t\u00a0 ]+/g, " ").trim();
      const heading = text.replace(/:$/, "").trimEnd();
      const line = { text, page: index + 1 };

      if (sectionHeading.test(heading)) {
        finish();
        entry = { section: heading, lines: [] };
      } else if (!bullet.test(text) && text.split(" ").length <= 30 && dateRange.test(text)) {
        finish();
        entry = { section: entry.section, header: line, lines: [] };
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

import { extractText, getDocumentProxy } from "unpdf";
import { hasInstructionOverride, UnsafeInstructionError } from "../security/untrusted-text";
import { chunkResumePages } from "./chunks";
import { redactResumeText } from "./redaction";

const maxResumePages = 25;

export async function extractResumeChunks(bytes: Uint8Array) {
  const document = await getDocumentProxy(bytes, {
    isEvalSupported: false,
    maxImageSize: 16_777_216,
  });
  try {
    if (document.numPages > maxResumePages) {
      throw new Error(`Upload a resume with at most ${maxResumePages} pages.`);
    }
    const { text } = await extractText(document, { mergePages: false });
    if (hasInstructionOverride(text.join("\n"))) throw new UnsafeInstructionError();
    const categories = new Set<string>();
    function sanitize(value: string) {
      const result = redactResumeText(value);
      result.categories.forEach((category) => categories.add(category));
      return result.text;
    }

    // Redact before splitting so a match cannot be divided at a chunk boundary.
    const chunks = chunkResumePages(text.map(sanitize)).map(({ content, metadata }) => ({
      content: sanitize(content),
      // Chunk metadata uses a known heading, a page number, and a derived slug.
      metadata: { ...metadata, ...(metadata.section && { section: sanitize(metadata.section) }) },
    }));
    return { chunks, redactions: [...categories] };
  } finally {
    await document.destroy();
  }
}

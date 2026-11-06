import { extractText, getDocumentProxy } from "unpdf";
import { chunkResumePages } from "./chunks";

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
    return chunkResumePages(text);
  } finally {
    await document.destroy();
  }
}

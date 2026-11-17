import { getDocumentProxy } from "unpdf";
import { hasInstructionOverride, UnsafeInstructionError } from "../security/untrusted-text";
import { chunkResumePages } from "./chunks";
import { redactResumeText } from "./redaction";

const maxResumePages = 25;

type Page = Awaited<ReturnType<Awaited<ReturnType<typeof getDocumentProxy>>["getPage"]>>;
type Structure = NonNullable<Awaited<ReturnType<Page["getStructTree"]>>>;
type Block = { kind: "item" | "paragraph" };
const visibleMarker = /^(?:[•●▪◦‣∙·*]|[-–—](?=\s|$)|\d{1,3}[.)](?=\s|$))/u;

function indexBlocks(node: Structure, blocks: Map<string, Block>, inherited?: Block) {
  const block = node.role === "LI" ? { kind: "item" } as const
    : node.role === "P" && inherited?.kind !== "item" ? { kind: "paragraph" } as const
    : inherited;
  for (const child of node.children) {
    if ("role" in child) indexBlocks(child, blocks, block);
    else if (block && child.type === "content") blocks.set(child.id, block);
  }
}

async function extractPageText(page: Page) {
  const structure = await page.getStructTree();
  const blocks = new Map<string, Block>();
  if (structure) indexBlocks(structure, blocks);

  const { items } = await page.getTextContent({ includeMarkedContent: blocks.size > 0 });
  const active: (Block | undefined)[] = [];
  const started = new Set<Block>();
  let result = "";
  for (const item of items) {
    if (!("str" in item)) {
      if (item.type === "endMarkedContent") active.pop();
      else active.push(blocks.get(item.id) ?? active.at(-1));
      continue;
    }
    const block = active.at(-1);
    if (block && item.str.trim() && !started.has(block)) {
      started.add(block);
      result = result.trimEnd();
      if (result) result += block.kind === "paragraph" ? "\n\n" : "\n";
      if (block.kind === "item" && !visibleMarker.test(item.str.trimStart())) result += "• ";
    }
    result += item.str + (item.hasEOL ? "\n" : "");
  }
  return result;
}

export async function extractResumeChunks(bytes: Uint8Array) {
  const document = await getDocumentProxy(bytes, {
    isEvalSupported: false,
    maxImageSize: 16_777_216,
  });
  try {
    if (document.numPages > maxResumePages) {
      throw new Error(`Upload a resume with at most ${maxResumePages} pages.`);
    }
    const text = await Promise.all(Array.from({ length: document.numPages }, async (_, index) =>
      extractPageText(await document.getPage(index + 1))));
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

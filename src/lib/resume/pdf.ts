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

type PositionedText = { text: string; x: number; y: number; width: number; height: number; block?: Block };

function spatialOrder(items: PositionedText[], width: number): PositionedText[][] {
  const ordered = (values: PositionedText[]) => [...values].sort((a, b) => b.y - a.y || a.x - b.x);
  let best: { gap: number; left: PositionedText[]; right: PositionedText[]; spanning: PositionedText[] } | undefined;
  for (let cut = width * 0.18; cut < width * 0.65; cut += 3) {
    const left = items.filter(item => item.x + item.width <= cut);
    const right = items.filter(item => item.x >= cut);
    const spanning = items.filter(item => item.x < cut && item.x + item.width > cut);
    if (left.length < Math.max(5, items.length * 0.12) || right.length < Math.max(5, items.length * 0.12)) continue;
    const top = Math.min(Math.max(...left.map(i => i.y)), Math.max(...right.map(i => i.y)));
    const bottom = Math.max(Math.min(...left.map(i => i.y)), Math.min(...right.map(i => i.y)));
    if (top - bottom < 100 || spanning.some(item => item.y <= top && item.y >= bottom)) continue;
    const gap = Math.min(...right.map(i => i.x)) - Math.max(...left.map(i => i.x + i.width));
    if (gap >= 14 && (!best || gap > best.gap)) best = { gap, left, right, spanning };
  }
  if (!best) return [ordered(items)];
  const top = Math.min(Math.max(...best.left.map(i => i.y)), Math.max(...best.right.map(i => i.y)));
  const bottom = Math.max(Math.min(...best.left.map(i => i.y)), Math.min(...best.right.map(i => i.y)));
  return [
    ordered(best.spanning.filter(item => item.y > top)),
    ordered(best.left),
    ordered(best.right),
    ordered(best.spanning.filter(item => item.y < bottom)),
  ];
}

async function extractPageText(page: Page) {
  const structure = await page.getStructTree();
  const blocks = new Map<string, Block>();
  if (structure) indexBlocks(structure, blocks);
  const { items } = await page.getTextContent({ includeMarkedContent: blocks.size > 0 });
  const active: (Block | undefined)[] = [];
  const positioned: PositionedText[] = [];
  for (const item of items) {
    if (!("str" in item)) {
      if (item.type === "endMarkedContent") active.pop();
      else active.push(blocks.get(item.id) ?? active.at(-1));
    } else if (item.str.trim()) {
      positioned.push({ text: item.str, x: item.transform[4], y: item.transform[5], width: item.width,
        height: Math.max(1, item.height), block: active.at(-1) });
    }
  }
  const started = new Set<Block>();
  const output: string[] = [];
  for (const column of spatialOrder(positioned, page.view[2] - page.view[0])) {
    const rows: PositionedText[][] = [];
    for (const item of column) {
      const row = rows.at(-1);
      if (row && Math.abs(row[0].y - item.y) <= Math.max(row[0].height, item.height) * 0.35) row.push(item);
      else rows.push([item]);
    }
    let previous: PositionedText | undefined;
    for (const row of rows) {
      row.sort((a, b) => a.x - b.x);
      let line = "";
      let end = 0;
      for (const item of row) {
        if (line && item.x - end > 1 && !/\s$/.test(line) && !/^\s/.test(item.text)) line += " ";
        line += item.text; end = item.x + item.width;
      }
      const first = row[0];
      const block = first.block;
      if (previous && (previous.y - first.y > Math.max(previous.height, first.height) * 1.9
          || (block?.kind === "paragraph" && previous.block && previous.block !== block))) output.push("");
      if (block?.kind === "item" && !started.has(block) && !visibleMarker.test(line.trimStart())) line = "• " + line;
      for (const item of row) if (item.block) started.add(item.block);
      output.push(line.trim()); previous = first;
    }
    if (column.length) output.push("");
  }
  return output.join("\n").trim();
}

export async function extractResumeChunks(bytes: Uint8Array, options: { redactPii?: boolean } = {}) {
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
      if (options.redactPii === false) return value;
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

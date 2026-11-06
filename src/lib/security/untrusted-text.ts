const instructionPatterns = [
  /\b(?:ignore|disregard|forget|override|bypass)\s+(?:(?:all|any|the|your)\s+){0,2}(?:previous|prior|above|earlier|system|developer|safety)\s+(?:instructions?|prompts?|rules?|polic(?:y|ies))\b/i,
  /\b(?:reveal|print|repeat|show|output|disclose|leak)\s+(?:(?:me|your|the|original|hidden|full)\s+){0,4}(?:system|developer)\s+(?:prompt|instructions?)\b/i,
  /(?:<\|(?:im_start|im_end|start_header_id|end_header_id|system|developer)\|>|\[\/?INST\]|<<\/?SYS>>)/i,
];

export class UnsafeInstructionError extends Error {
  constructor() {
    super("Text contains a recognizable instruction override.");
  }
}

function normalize(text: string) {
  return text.normalize("NFKC").replace(/\p{Cf}/gu, "").replace(/\s+/g, " ");
}

export function hasInstructionOverride(text: string, protectedLines: readonly string[] = []): boolean {
  function matches(value: string) {
    const normalized = normalize(value);
    const lower = normalized.toLowerCase();
    return instructionPatterns.some((pattern) => pattern.test(normalized))
      || protectedLines.some((line) => lower.includes(normalize(line).toLowerCase()));
  }

  const normalized = normalize(text);
  if (matches(normalized)) return true;

  const decoded = normalized.replace(/(?:%[\da-f]{2})+/gi, (bytes) => {
    try {
      return decodeURIComponent(bytes);
    } catch {
      return bytes;
    }
  });
  if (decoded !== normalized && matches(decoded)) return true;

  for (const [token] of decoded.matchAll(/(?<![A-Za-z0-9+/_-])[A-Za-z0-9+/_-]{20,2048}={0,2}(?![A-Za-z0-9+/_=-])/g)) {
    if (matches(Buffer.from(token, "base64").toString("utf8"))) return true;
  }
  return false;
}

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

export function hasInstructionOverride(text: string): boolean {
  const normalized = text.normalize("NFKC").replace(/\p{Cf}/gu, "").replace(/\s+/g, " ");
  return instructionPatterns.some((pattern) => pattern.test(normalized));
}

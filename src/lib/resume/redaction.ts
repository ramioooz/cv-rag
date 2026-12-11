const rules = [
  ["email", /[\p{L}\d_%+.-]+[ \t]*(?:@|\[\s*at\s*\]|\(\s*at\s*\))[ \t]*[\p{L}\d-]+(?:[ \t]*(?:\.|\[\s*dot\s*\]|\(\s*dot\s*\))[ \t]*[\p{L}\d-]+)+/giu],
  ["birth date", /\b(?:date of birth|birth\s*date|d\.?o\.?b\.?|born on)\b[ \t]*[:–-]?\s*(?=[^\n|•]*\d)[^\n|•]+/gi],
  ["identification number", /\b(?:emirates id|national id(?:entification)?|passport|social security(?: number)?|ssn|driver'?s licen[cs]e|tax id)\b[ \t]*(?:number|no\.?|#)?[ \t]*[:–-]?\s*(?=[^\n|•]*\d)[^\n|•]+/gi],
  ["identification number", /\b\d{3}-\d{2}-\d{4}\b|\b784-\d{4}-\d{7}-\d\b/g],
  ["address", /\b(?:(?:home|street|postal|mailing|residential)\s+)?address[ \t]*:[ \t]*\n?[ \t]*[^\n|•]+/gi],
  ["address", /\b\d{1,6}[a-z]?[ \t]+(?:[\p{L}\d.'-]+[ \t]+){1,6}(?:street|st\.?|road|rd\.?|avenue|ave\.?|lane|ln\.?|drive|dr\.?|boulevard|blvd\.?|court|ct\.?|way)\b[^\n|•]*/giu],
  ["phone", /\b(?:phone|mobile|telephone|tel|whatsapp)\b[ \t]*(?:(?:number|no\.?)\s*)?[:–-]?\s*(?:\+?\d|\(\d)[\d ().\t-]{5,24}\d(?:[ \t]*(?:ext\.?|extension|x)[ \t]*\d{1,6})?/gi],
] as const;

const phoneCandidate = /(?<![\p{L}\d])(?:\+?\d|\(\d)[\d ().\t-]{6,24}\d(?![\p{L}\d])/gu;

export function redactResumeText(input: string) {
  const categories = new Set<string>();
  let text = input.normalize("NFKC").replace(/[\u200b\ufeff]/g, "");
  for (const [category, pattern] of rules) {
    text = text.replace(pattern, (match) => {
      categories.add(category);
      return "[redacted " + category + "]" + (match.match(/[ \t]+$/)?.[0] ?? "");
    });
  }
  text = text.replace(phoneCandidate, (candidate) => {
    const digits = candidate.replace(/\D/g, "");
    if (digits.length < (candidate.startsWith("+") ? 8 : 10) || digits.length > 15) return candidate;
    categories.add("phone");
    return "[redacted phone]";
  });
  return { text, categories: [...categories] };
}

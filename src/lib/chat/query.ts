import { redactResumeText } from "../resume/redaction";
import { hasInstructionOverride } from "../security/untrusted-text";

export type ChatHistory = readonly { role: "user" | "assistant"; content: string }[];
export type SearchQuery = ReturnType<typeof buildSearchQuery>;
const ignored = new Set("a an the and or of to in for with what which how many does do did is are was were have has he she his her their it that those these one second first third i you me my your cv resume according stated state states listed list give gives about specific specifically more less than under over at most least no not tell can could would please".split(" "));

export function searchTerms(value: string, limit = 32) {
  return [...new Set((value.normalize("NFKC").toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}+#._'-]*/gu) ?? [])
    .map(term => term.replace(/[._'-]+$/, "")).filter(term => term.length > 1 && !ignored.has(term)))].slice(0, limit);
}

export function boundedHistory(history: ChatHistory = []) {
  let remaining = 2400;
  return history.slice(-5).reverse().map(({ role, content }) => {
    const clean = redactResumeText(content).text;
    if (remaining <= 0 || hasInstructionOverride(clean)) return { role, content: "" };
    const value = Array.from(clean).slice(0, Math.min(700, remaining)).join("");
    remaining -= Array.from(value).length;
    return { role, content: value };
  }).filter(item => item.content).reverse();
}

export function buildSearchQuery(question: string, history: ChatHistory = []) {
  const original = redactResumeText(question).text.trim();
  const recent = boundedHistory(history).slice(-3);
  const context = recent.map(item => item.content).join("\n").slice(0, 1400);
  const currentTerms = searchTerms(original);
  const historyTerms = searchTerms(context).filter(term => !currentTerms.includes(term)).slice(0, 24);
  return {
    question: original, currentTerms, historyTerms,
    embeddingText: (context ? `${original}\nRecent conversation context:\n${context}` : original).slice(0, 2000),
    lexicalText: [...currentTerms, ...historyTerms].map(term => `"${term.replaceAll('"', '')}"`).join(" OR "),
  };
}

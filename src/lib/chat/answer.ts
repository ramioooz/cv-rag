import { setTimeout as delay } from "node:timers/promises";
import { type GoogleLanguageModelOptions } from "@ai-sdk/google";
import { createUIMessageStream, createUIMessageStreamResponse, jsonSchema, Output, streamText, type UIMessageChunk } from "ai";
import { getChatModel } from "../ai/provider-registry";
import { resolveActiveChatModel } from "../ai/provider-settings";
import { recordProviderUsage } from "../ai/usage-limits";
import { redactResumeText } from "../resume/redaction";
import { hasInstructionOverride } from "../security/untrusted-text";
import type { ContactResponse } from "./contact-response";
import { boundedHistory, type ChatHistory } from "./query";
import { isSafeAnswerSegment, isSafeResumeText, noResumeAnswer, responseInstructions, validateResumeResponse, type ResponseEvidence, type ResumeResponse } from "./response";

export { noResumeAnswer } from "./response";
const answerSegmentSchema = jsonSchema<{ text: string; suggestions: unknown[] }>({
  type: "object", additionalProperties: false,
  properties: {
    text: { type: "string", description: "One self-contained answer sentence. Use separate elements for separate sentences. Empty only for follow-up suggestions." },
    suggestions: { type: "array", description: "Empty for answer sentences. Use the final element for follow-up suggestions.", items: {
      type: "object", additionalProperties: false,
      properties: {
        question: { type: "string" }, focus: { type: "string" },
        evidence: { type: "array", items: {
          type: "object", additionalProperties: false,
          properties: { id: { type: "string" }, quote: { type: "string" } }, required: ["id", "quote"],
        } },
      }, required: ["question", "focus", "evidence"],
    } },
  }, required: ["text", "suggestions"],
});
const answerError = "Could not generate an answer. Try again.";
const headers = { "Cache-Control": "no-store" };
const genericSubjects = new Set("he she they you i we it this that the a an candidate owner person portfolio user".split(" "));
const fallbackScaffolding = new Set("what which who whom whose how when where why does do did has have had is are was were can could would will should may might the a an and or of to in on at by for from with about he she they them you your yours his her hers their theirs we us our ours me my mine it its this that experience background skill skills technology technologies service services resume résumé profile answer information owner person's personal relevant professional expertise familiar using use used demonstrate demonstrated list listed tell describe share talk mention capable capability abilities".split(" "));

function evidenceSentenceForQuestion(question: string, chunks: ResponseEvidence) {
  const subject = question.trim().match(/^(?:does|do|did|can|could|has|have|is|are|was|were)\s+([\p{L}][\p{L}'’-]*)\s+/iu)?.[1];
  const subjectName = subject && !genericSubjects.has(subject.toLowerCase())
    ? `${subject[0].toLocaleUpperCase()}${subject.slice(1)}`
    : undefined;
  const normalizedQuestion = question.trim().replace(/^(?:does|do|did|can|could|has|have|is|are|was|were)\s+[\p{L}][\p{L}'’-]*\s+/iu, "")
    .normalize("NFKC").toLowerCase().replace(/\bamazon\s+web\s+services\b/gu, "aws");
  const focusTerms = [...new Set((normalizedQuestion.match(/[\p{L}\p{N}]+/gu) ?? [])
    .filter((term) => term.length > 1 && !fallbackScaffolding.has(term)))];
  if (!focusTerms.length) return;

  for (const chunk of chunks) {
    const sentences = chunk.content.replace(/\s+/gu, " ").trim().split(/(?<=[.!?])\s+/u);
    for (const sentence of sentences) {
      const candidate = sentence.trim();
      const normalizedCandidate = candidate.normalize("NFKC").toLowerCase().replace(/\bamazon\s+web\s+services\b/gu, "aws");
      const candidateTerms = new Set(normalizedCandidate.match(/[\p{L}\p{N}]+/gu) ?? []);
      if (focusTerms.every((term) => candidateTerms.has(term)) && isSafeResumeText(candidate)) {
        const experienceClaim = [
          /\b(?:a\s+)?(?:strong\s+)?background in\s+([^,.;(]+)/iu,
          /\bexperience (?:with|in)\s+([^,.;(]+)/iu,
          /\bexperienced (?:with|in)\s+([^,.;(]+)/iu,
          /\bworked with\s+([^,.;(]+)/iu,
        ].map((pattern) => candidate.match(pattern)).find((match) => {
          if (!match) return false;
          const claimTerms = new Set(match[1].normalize("NFKC").toLowerCase().replace(/\bamazon\s+web\s+services\b/gu, "aws").match(/[\p{L}\p{N}]+/gu) ?? []);
          return focusTerms.every((term) => claimTerms.has(term));
        });
        if (experienceClaim) {
          const claimEnd = (experienceClaim.index ?? 0) + experienceClaim[0].length;
          const detailMatch = candidate.slice(claimEnd).match(/^\s*(\([^)]{1,200}\))(?:,\s*(including\s+[^.]{1,180}))?/iu);
          const examples = detailMatch?.[1] ?? "";
          const additionalDetails = detailMatch?.[2] ? `, ${detailMatch[2]}` : "";
          const answerPrefix = subjectName ? `Yes. ${subjectName} has experience with` : "Yes. The résumé describes experience with";
          return `${answerPrefix} ${experienceClaim[1].trim()}${examples ? ` ${examples}` : ""}${additionalDetails}.`;
        }
        return `The résumé states: ${candidate}`;
      }
    }
  }
}

export async function generateResumeResponse(
  question: string, history: ChatHistory, chunks: ResponseEvidence, signal?: AbortSignal,
  requestId?: string,
  onAnswerDelta?: (delta: string) => void,
): Promise<ResumeResponse> {
  let bytes = 0;
  const resume = chunks.map(({ id, content }, index) => ({ id: id ?? `excerpt-${index}`, content: redactResumeText(content).text.replace(
      /^\s*(?:location|city|based in|home address)\s*[:–-][^\n]+/gimu, "[redacted contact location]",
    ) }))
    .filter(({ content }) => {
      if (hasInstructionOverride(content)) return false;
      bytes += new TextEncoder().encode(content).length;
      return bytes <= 16_000;
    });
  if (!resume.length) {
    console.info(JSON.stringify({ event: "chat_diagnostic", requestId, stage: "result", outcome: "no_chunks" }));
    return { answer: "I couldn’t find enough information in the résumé to answer that.", suggestions: [] };
  }
  const conversation = boundedHistory(history);
  const prompt = JSON.stringify({ question: redactResumeText(question).text, conversation, resume });
  if (new TextEncoder().encode(prompt + responseInstructions).length > 28_000) throw new Error(answerError);
  const configuration = await resolveActiveChatModel();
  const startedAt = Date.now();
  let providerFailed = false;
  const generation = streamText({
    model: getChatModel(configuration.provider, configuration.model, configuration.apiKey), system: responseInstructions, prompt, output: Output.array({ element: answerSegmentSchema, maxItems: 6 }),
    maxOutputTokens: 1024, maxRetries: 0, abortSignal: signal,
    ...(configuration.provider === "google" ? {
      providerOptions: { google: { thinkingConfig: { thinkingLevel: "minimal", includeThoughts: false } } satisfies GoogleLanguageModelOptions },
    } : {}),
    onError: () => { providerFailed = true; },
  });
  let answer = "";
  const suggestions: unknown[] = [];
  let suggestionsOnlySeen = false;
  let rejected = false;
  let segments = 0;
  let sentAnswer = false;
  for await (const segment of generation.elementStream) {
    segments += 1;
    if (rejected || signal?.aborted) continue;
    if (!segment || typeof segment.text !== "string" || !Array.isArray(segment.suggestions) || suggestionsOnlySeen) {
      rejected = true;
      continue;
    }
    const text = segment.text.trim();
    suggestions.push(...segment.suggestions.slice(0, 6 - suggestions.length));
    if (!text) {
      suggestionsOnlySeen = true;
      continue;
    }
    if (answer === noResumeAnswer
        || (text === noResumeAnswer && answer) || !isSafeAnswerSegment(text, answer)) {
      rejected = true;
      continue;
    }
    const delta = answer ? "\n\n" + text : text;
    answer += delta;
    if (onAnswerDelta && answer !== noResumeAnswer) {
      onAnswerDelta(delta);
      sentAnswer = true;
    }
  }
  if (providerFailed || signal?.aborted) throw new Error(answerError);
  const [usage, finishReason] = await Promise.all([generation.totalUsage, generation.finishReason]);
  const completed = finishReason === "stop";
  const output = completed ? await Promise.resolve(generation.output).catch(() => undefined) : undefined;
  if (!signal?.aborted) await recordProviderUsage(configuration.provider, configuration.model, usage.inputTokens ?? null, usage.outputTokens ?? null);
  console.info(JSON.stringify({ event: "chat_diagnostic", requestId, stage: "generation", outcome: completed ? "completed" : "incomplete", provider: configuration.provider, model: configuration.model, durationMs: Date.now() - startedAt, finishReason, inputTokens: usage.inputTokens, outputTokens: usage.outputTokens }));

  if (!output || output.length !== segments) {
    console.info(JSON.stringify({ event: "chat_diagnostic", requestId, stage: "result", outcome: completed ? "unreadable" : "incomplete" }));
    if (sentAnswer) throw new Error(answerError);
    return { answer: "I couldn’t complete the answer. Please try again.", suggestions: [] };
  }
  if (rejected || !answer) {
    console.info(JSON.stringify({ event: "chat_diagnostic", requestId, stage: "result", outcome: "validation_failed" }));
    if (sentAnswer) throw new Error(answerError);
    return { answer: "I couldn’t verify the answer. Please try again.", suggestions: [] };
  }
  const validated = validateResumeResponse({ answer, suggestions }, resume, [...conversation.filter(item => item.role === "user").map(item => item.content), question]);
  const evidenceAnswer = validated.answer === noResumeAnswer ? evidenceSentenceForQuestion(question, resume) : undefined;
  const response = evidenceAnswer ? { ...validated, answer: evidenceAnswer } : validated;
  const outcome = response.answer === noResumeAnswer ? "model_insufficient_evidence" : "answered";
  console.info(JSON.stringify({ event: "chat_diagnostic", requestId, stage: "result", outcome }));
  return outcome === "model_insufficient_evidence" ? { answer: "I couldn’t find enough information in the résumé to answer that.", suggestions: [] } : response;
}

export async function generateResumeAnswer(question: string, history: ChatHistory, chunks: ResponseEvidence, signal?: AbortSignal) {
  return (await generateResumeResponse(question, history, chunks, signal)).answer;
}

const wordSegmenter = new Intl.Segmenter(undefined, { granularity: "word" });
const wordDelayMs = 24;
const maxUpdatesPerSegment = 32;

function paceAnswerText(signal?: AbortSignal): TransformStream<UIMessageChunk, UIMessageChunk> {
  return new TransformStream({
    async transform(chunk, controller) {
      if (chunk.type !== "text-delta" || signal?.aborted) {
        controller.enqueue(chunk);
        return;
      }

      const words = Array.from(wordSegmenter.segment(chunk.delta)).filter(word => word.isWordLike);
      const wordsPerUpdate = Math.max(1, Math.ceil(words.length / maxUpdatesPerSegment));
      let offset = 0;
      for (let index = wordsPerUpdate; index < words.length && !signal?.aborted; index += wordsPerUpdate) {
        const end = words[index].index;
        controller.enqueue({ ...chunk, delta: chunk.delta.slice(offset, end) });
        offset = end;
        await delay(wordDelayMs, undefined, { signal }).catch(() => {});
      }
      controller.enqueue({ ...chunk, delta: chunk.delta.slice(offset) });
    },
  });
}

export function streamContactAnswer(response: ContactResponse) {
  const stream = createUIMessageStream({
    execute({ writer }) {
      writer.write({ type: "start" });
      writer.write({ type: "text-start", id: "answer" });
      writer.write({ type: "text-delta", id: "answer", delta: response.text });
      writer.write({ type: "text-end", id: "answer" });
      if (response.linkToContact) writer.write({ type: "data-contact-link", data: true });
      writer.write({ type: "finish", finishReason: "stop" });
    },
  });
  return createUIMessageStreamResponse({ headers, stream });
}

export function streamResumeAnswer(question: string, history: ChatHistory, chunks: ResponseEvidence, signal?: AbortSignal, requestId?: string) {
  const stream = createUIMessageStream({
    onError: () => answerError,
    async execute({ writer }) {
      writer.write({ type: "start" });
      let response: ResumeResponse;
      let textStarted = false;
      function writeAnswerDelta(delta: string) {
        if (!textStarted) {
          writer.write({ type: "text-start", id: "answer" });
          textStarted = true;
        }
        writer.write({ type: "text-delta", id: "answer", delta });
      }
      try {
        response = await generateResumeResponse(question, history, chunks, signal, requestId, writeAnswerDelta);
      } catch {
        console.error(JSON.stringify({ event: "chat_diagnostic", requestId, stage: "generation", outcome: "failed" }));
        throw new Error(answerError);
      }
      if (!textStarted) writeAnswerDelta(response.answer);
      writer.write({ type: "text-end", id: "answer" });
      writer.write({ type: "data-suggestions", data: response.suggestions });
      writer.write({ type: "finish", finishReason: "stop" });
    },
  });
  return createUIMessageStreamResponse({ headers, stream: stream.pipeThrough(paceAnswerText(signal)) });
}

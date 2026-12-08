"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { defaultRehypePlugins, Streamdown } from "streamdown";
import { starterQuestions, type SuggestionTopic } from "./chat-suggestions";

function messageText(message: UIMessage) {
  return message.parts.map((part) => part.type === "text" ? part.text : "").join("");
}

class ChatHttpError extends Error {
  constructor(readonly status: number) {
    super("Chat request failed");
  }
}

const transport = new DefaultChatTransport({
  api: "/api/chat",
  prepareSendMessagesRequest({ messages }) {
    return {
      body: {
        messages: messages
          .filter((message) => (message.role === "user" || message.role === "assistant") && messageText(message).trim())
          .slice(-6)
          .map((message) => ({
            role: message.role,
            content: Array.from(messageText(message)).slice(0, 4000).join(""),
          })),
      },
    };
  },
  async fetch(input, init) {
    const response = await fetch(input, init);
    if (!response.ok) throw new ChatHttpError(response.status);
    return response;
  },
});

function errorText(error: Error) {
  if (error instanceof ChatHttpError && error.status === 429) return "Too many questions. Wait a minute and try again.";
  if (error instanceof ChatHttpError && error.status === 400) return "Try a shorter or rephrased question about the portfolio.";
  return "Chat is temporarily unavailable. Try again shortly.";
}

const answerElements = ["p", "ul", "ol", "li", "strong", "em", "br"];
const answerComponents = { ul: "ul", ol: "ol", li: "li", strong: "strong", em: "em" } as const;
const answerRehypePlugins = [defaultRehypePlugins.sanitize];
const reducedMotionQuery = "(prefers-reduced-motion: reduce)";

function subscribeToReducedMotion(onChange: () => void) {
  const mediaQuery = window.matchMedia(reducedMotionQuery);
  mediaQuery.addEventListener("change", onChange);
  return () => mediaQuery.removeEventListener("change", onChange);
}

function AssistantAnswer({ content, reveal, follow }: {
  content: string;
  reveal: boolean;
  follow: () => void;
}) {
  const [visibleLength, setVisibleLength] = useState(0);
  const revealedLength = useRef(0);
  const reducedMotion = useSyncExternalStore(
    subscribeToReducedMotion,
    () => window.matchMedia(reducedMotionQuery).matches,
    () => false,
  );

  useEffect(() => {
    if (!reveal || reducedMotion) return;
    const wordEnds = Array.from(content.matchAll(/\S+\s*/gu), (match) => match.index + match[0].length);
    let nextWord = wordEnds.findIndex((end) => end > revealedLength.current);
    if (nextWord === -1) return;

    const wordsPerTick = Math.ceil(wordEnds.length / 24);
    const timer = window.setInterval(() => {
      nextWord = Math.min(nextWord + wordsPerTick, wordEnds.length);
      revealedLength.current = wordEnds[nextWord - 1];
      setVisibleLength(revealedLength.current);
      if (nextWord === wordEnds.length) window.clearInterval(timer);
    }, 35);
    return () => window.clearInterval(timer);
  }, [content, reducedMotion, reveal]);

  useLayoutEffect(follow, [follow, reducedMotion, reveal, visibleLength]);

  return (
    <Streamdown
      className="chat-answer mt-1 wrap-anywhere text-stone-100"
      allowedElements={answerElements}
      components={answerComponents}
      rehypePlugins={answerRehypePlugins}
      skipHtml
      unwrapDisallowed
    >
      {reveal && !reducedMotion ? content.slice(0, visibleLength) : content}
    </Streamdown>
  );
}

function QuestionSuggestions({ label, questions, onSelect }: {
  label: string;
  questions: readonly string[];
  onSelect: (question: string) => void;
}) {
  if (!questions.length) return null;

  return (
    <ul aria-label={label} className="mt-3 flex flex-wrap gap-2">
      {questions.map((question) => (
        <li key={question}>
          <button type="button" onClick={() => onSelect(question)}
            className="rounded-lg border border-stone-600 px-3 py-2 text-left text-sm text-amber-200 hover:border-amber-200 focus-visible:border-amber-200">
            {question}
          </button>
        </li>
      ))}
    </ul>
  );
}

export default function VisitorChat({ topics = [], displayName }: {
  topics?: readonly SuggestionTopic[];
  displayName?: string;
}) {
  const [input, setInput] = useState("");
  const questionInput = useRef<HTMLInputElement>(null);
  const conversation = useRef<HTMLDivElement>(null);
  const followLatest = useRef(true);
  const { messages, sendMessage, status, error, clearError } = useChat({ transport });
  const busy = status === "submitted" || status === "streaming";
  const latest = messages.at(-1);
  const waiting = busy && (latest?.role !== "assistant" || !messageText(latest).trim());
  const latestAnswer = latest?.role === "assistant" ? messageText(latest).trim() : "";
  const followUps = status === "ready" && !error && latestAnswer
    ? latest?.parts.flatMap(part => part.type === "data-suggestions" && Array.isArray(part.data)
      ? part.data.filter((question): question is string => typeof question === "string" && question.length <= 180).slice(0, 2) : []) ?? []
    : [];

  const scrollToLatest = useCallback(() => {
    const panel = conversation.current;
    if (panel && followLatest.current) panel.scrollTop = panel.scrollHeight;
  }, []);

  useLayoutEffect(scrollToLatest, [messages, followUps.length, scrollToLatest]);

  function sendQuestion(text: string) {
    if (!text || busy) return;
    clearError();
    setInput("");
    followLatest.current = true;
    void sendMessage({ text });
  }

  function selectQuestion(question: string) {
    sendQuestion(question);
    questionInput.current?.focus({ preventScroll: true });
  }

  return (
    <section aria-labelledby="visitor-chat-title" className="mt-12 rounded-xl border border-stone-800 bg-stone-900 p-5 sm:p-6">
      <h2 id="visitor-chat-title" className="flex items-center gap-3 text-xl font-semibold text-amber-200">
        <svg aria-hidden="true" viewBox="0 0 24 24" className="size-6 shrink-0" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.7">
          <path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H6l-3 2v-6.5a7.5 7.5 0 1 1 17-3Z" />
          <path d="M8 11h8M8 14h5" />
        </svg>
        Ask about my experience
      </h2>
      <p className="mt-2 text-sm text-stone-300">Ask about professional experience, projects, or skills.</p>
      <div
        ref={conversation}
        role="log"
        aria-label="Chat conversation"
        className="mt-4 max-h-96 space-y-3 overflow-y-auto pe-2 [scrollbar-color:var(--color-stone-500)_var(--color-stone-900)] [scrollbar-gutter:stable] [scrollbar-width:thin]"
        onScroll={({ currentTarget: panel }) => {
          followLatest.current = panel.scrollHeight - panel.scrollTop - panel.clientHeight <= 48;
        }}
      >
        {messages.map((message) => {
          const content = messageText(message);
          return content && (
            <article key={message.id} className="rounded-lg border border-stone-700 p-3">
              <h3 className="text-sm font-semibold text-amber-200">{message.role === "user" ? "You" : "Portfolio assistant"}</h3>
              {message.role === "assistant"
                ? <AssistantAnswer content={content} reveal={message.id === latest?.id} follow={scrollToLatest} />
                : <p className="mt-1 whitespace-pre-wrap wrap-anywhere text-stone-100">{content}</p>}
              {message.id === latest?.id && (
                <QuestionSuggestions label="Follow-up questions" questions={followUps} onSelect={selectQuestion} />
              )}
            </article>
          );
        })}
      </div>
      {waiting && <p role="status" className="mt-3 text-sm text-stone-300">Thinking…</p>}
      {error && <p role="alert" className="mt-3 text-sm text-amber-200">{errorText(error)}</p>}
      {status === "ready" && messages.length === 0 && (
        <QuestionSuggestions label="Starter questions" questions={starterQuestions(topics, displayName)} onSelect={selectQuestion} />
      )}
      <form onSubmit={(event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        sendQuestion(input.trim());
      }} className="mt-4 space-y-2">
        <label htmlFor="visitor-question" className="block text-sm font-medium">Your question</label>
        <div className="flex flex-wrap gap-2">
          <input ref={questionInput} id="visitor-question" type="text" value={input} onChange={(event) => setInput(event.target.value)}
            maxLength={500} required className="min-w-0 flex-1 basis-48 rounded-lg border border-stone-600 bg-stone-950 p-2" />
          <button type="submit" disabled={busy || !input.trim()}
            className="inline-flex items-center gap-2 rounded-lg bg-amber-200 px-4 py-2 font-semibold text-stone-950 hover:bg-amber-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200 disabled:opacity-50">
            <svg aria-hidden="true" viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8">
              <path d="m22 2-7 20-4-9-9-4 20-7Z" /><path d="M22 2 11 13" />
            </svg>
            Send
          </button>
        </div>
      </form>
    </section>
  );
}

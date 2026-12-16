"use client";

import Link from "next/link";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { defaultRehypePlugins, Streamdown } from "streamdown";
import { starterQuestions, type SuggestionTopic } from "./chat-suggestions";
import { PortfolioIcon } from "./icons";

function messageText(message: UIMessage) {
  return message.parts.map((part) => part.type === "text" ? part.text : "").join("");
}

class ChatHttpError extends Error {
  constructor(readonly status: number) {
    super("Chat request failed");
  }
}

const storageKey = "portfolio-chat-v1";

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
function AssistantAnswer({ content }: { content: string }) {
  return (
    <Streamdown
      className="chat-answer mt-1 wrap-anywhere text-stone-100"
      allowedElements={answerElements}
      components={answerComponents}
      rehypePlugins={answerRehypePlugins}
      skipHtml
      unwrapDisallowed
    >
      {content}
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

export default function VisitorChat({ topics = [], displayName, chatModelLabel }: {
  topics?: readonly SuggestionTopic[];
  displayName?: string;
  chatModelLabel?: string;
}) {
  const [input, setInput] = useState("");
  const questionInput = useRef<HTMLInputElement>(null);
  const conversation = useRef<HTMLDivElement>(null);
  const followLatest = useRef(true);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const pendingQuestion = useRef<string | null>(null);
  const { messages, setMessages, sendMessage, status, error, clearError } = useChat({ transport, onError: (failure) => {
    if (pendingQuestion.current) setErrors((current) => ({ ...current, [pendingQuestion.current!]: errorText(failure) }));
  } });
  const [restored, setRestored] = useState(false);

  useEffect(() => {
    if (window.location.hash === "#visitor-chat-title") {
      document.getElementById("visitor-chat-title")?.focus();
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(storageKey) ?? "null");
      if (saved && typeof saved === "object" && "messages" in saved && Array.isArray(saved.messages)) {
        const valid = saved.messages.filter((item: unknown): item is UIMessage =>
          !!item && typeof item === "object" && "id" in item && typeof item.id === "string"
          && "role" in item && (item.role === "user" || item.role === "assistant")
          && "parts" in item && Array.isArray(item.parts) && item.parts.every((part: unknown) =>
            !!part && typeof part === "object" && "type" in part && typeof part.type === "string"));
        setMessages(valid);
        if ("errors" in saved && saved.errors && typeof saved.errors === "object" && !Array.isArray(saved.errors)) {
          setErrors(Object.fromEntries(Object.entries(saved.errors).filter((entry): entry is [string, string] => typeof entry[1] === "string")));
        }
      }
    } catch { /* Storage may be unavailable or contain invalid data. */ }
    setRestored(true);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [setMessages]);

  useEffect(() => {
    if (!restored) return;
    try { localStorage.setItem(storageKey, JSON.stringify({ messages, errors })); } catch { /* Chat remains usable without storage. */ }
  }, [messages, errors, restored]);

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

  useLayoutEffect(scrollToLatest, [messages, followUps.length, waiting, scrollToLatest]);

  function sendQuestion(text: string) {
    if (!text || busy || !restored) return;
    clearError();
    setInput("");
    followLatest.current = true;
    const id = crypto.randomUUID();
    pendingQuestion.current = id;
    void sendMessage({ id, role: "user", parts: [{ type: "text", text }] });
  }

  function selectQuestion(question: string) {
    sendQuestion(question);
    questionInput.current?.focus({ preventScroll: true });
  }

  return (
    <section aria-labelledby="visitor-chat-title" className="min-w-0 overflow-hidden rounded-[1.35rem] border border-[#64513c] bg-[#1d1815] shadow-2xl">
      <header className="flex flex-wrap items-start justify-between gap-[.8rem] border-b border-[#443931] px-4 py-[1.35rem] min-[701px]:px-6">
        <div>
          <h2 id="visitor-chat-title" tabIndex={-1} className="flex scroll-mt-8 items-center gap-2 text-[1.3rem] font-bold">
            <PortfolioIcon name="chat" className="size-[1.1rem] shrink-0 text-[#ffdc91]" />
            Ask my CV
          </h2>
          <p className="text-[.88rem] text-[#b9afa4]">Explore my work in your own words.</p>
        </div>
        {chatModelLabel && <span className="wrap-anywhere rounded-full border border-[#443931] px-[.62rem] py-[.23rem] text-[.75rem] text-[#b9afa4]">Powered by <strong className="text-[#ffdc91]">{chatModelLabel}</strong></span>}
      </header>
      <div className="px-4 pt-4 pb-5 sm:px-6">
        {messages.length > 0 && <div className="mb-3 text-right">
          <button type="button" disabled={busy} onClick={() => {
            setMessages([]);
            setErrors({});
            clearError();
          }} className="text-[.8rem] text-[#b9afa4] underline underline-offset-[.2em] hover:text-[#ffdc91] disabled:opacity-50">Clear conversation</button>
        </div>}
        <div
          ref={conversation}
          data-lenis-prevent
          role="log"
          aria-label="Chat conversation"
          className="max-h-[17rem] space-y-4 overflow-y-auto pe-2 [scrollbar-color:var(--color-stone-500)_var(--color-stone-900)] [scrollbar-gutter:stable] [scrollbar-width:thin] min-[701px]:max-h-[clamp(6rem,calc(100svh-30rem),17rem)]"
          onScroll={({ currentTarget: panel }) => {
            followLatest.current = panel.scrollHeight - panel.scrollTop - panel.clientHeight <= 48;
          }}
        >
          {messages.map((message) => {
            const content = messageText(message);
            return content && (
              <article key={message.id} className={message.role === "user"
                ? "ml-auto w-fit max-w-[92%] rounded-xl rounded-br-sm bg-[#3c2e20] px-4 py-3"
                : "relative pl-12"}>
                {message.role === "assistant" && <span aria-hidden="true" className="absolute top-0 left-0 grid size-[2.2rem] place-items-center rounded-[.65rem] border border-[#624a30] bg-[#332719] text-[#ffdc91]">✦</span>}
                <h3 className="text-sm font-semibold text-amber-200">{message.role === "user" ? "You" : "Portfolio assistant"}</h3>
                {message.role === "assistant"
                  ? <AssistantAnswer content={content} />
                  : <p className="mt-1 whitespace-pre-wrap wrap-anywhere text-stone-100">{content}</p>}
                {message.role === "assistant" && message.parts.some(part => part.type === "data-contact-link" && part.data === true) && (
                  <Link href="/contact" className="mt-1 inline-block text-amber-200 underline underline-offset-4">See the Contact section</Link>
                )}
                {errors[message.id] && <p role="alert" className="mt-2 text-sm text-amber-200">{errors[message.id]}</p>}
                {message.id === latest?.id && (
                  <QuestionSuggestions label="Follow-up questions" questions={followUps} onSelect={selectQuestion} />
                )}
              </article>
            );
          })}
          {waiting && <p role="status" className="text-sm text-stone-300">Thinking…</p>}
        </div>

        {status === "ready" && messages.length === 0 && (
          <QuestionSuggestions label="Starter questions" questions={starterQuestions(topics, displayName)} onSelect={selectQuestion} />
        )}
      </div>
      <form onSubmit={(event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        sendQuestion(input.trim());
      }} className="space-y-2 border-t border-[#443931] px-4 py-5 sm:px-6">
        <label htmlFor="visitor-question" className="block text-[.875rem] font-normal">Your question</label>
        <div className="flex flex-wrap gap-2">
          <input ref={questionInput} id="visitor-question" type="text" value={input} onChange={(event) => setInput(event.target.value)}
            maxLength={500} required className="min-w-0 flex-1 rounded-lg border border-[#443931] bg-[#100e0d] px-3 py-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200" />
          <button type="submit" disabled={!restored || busy || !input.trim()}
            className="inline-flex items-center gap-2 rounded-lg bg-[#ffdc91] px-4 py-2 text-base leading-[1.6] font-[650] text-[#20170d] hover:bg-[#ffe8b6] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200 disabled:opacity-50">
            <PortfolioIcon name="send" className="size-4" />
            Send
          </button>
        </div>
      </form>
    </section>
  );
}

import { BodyTooLargeError, readLimitedBody } from "../http/body";

import { hasInstructionOverride } from "../security/untrusted-text";

const maxBodyBytes = 32 * 1024;
const maxQuestionCharacters = 500;
const maxMessageCharacters = 4000;
const recentMessages = 6;
const maxMessages = 32;

type ChatMessage = { role: "user" | "assistant"; content: string };

export class ChatRequestError extends Error {
  constructor(message: string, readonly status: 400 | 413) {
    super(message);
  }
}

function parseMessage(input: unknown): ChatMessage {
  if (!input || typeof input !== "object" || !("role" in input) || !("content" in input)
      || (input.role !== "user" && input.role !== "assistant")
      || typeof input.content !== "string" || !input.content.trim()
      || Array.from(input.content).length > maxMessageCharacters) {
    throw new ChatRequestError("Provide nonempty user or assistant messages.", 400);
  }
  return { role: input.role, content: input.content };
}

export async function parseChatRequest(request: Request) {
  let payload: unknown;
  try {
    const bytes = await readLimitedBody(request, maxBodyBytes);
    payload = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch (error) {
    if (error instanceof BodyTooLargeError) {
      throw new ChatRequestError("Chat request is too large.", 413);
    }
    throw new ChatRequestError("Provide a valid JSON chat request.", 400);
  }

  if (!payload || typeof payload !== "object" || !("messages" in payload)
      || !Array.isArray(payload.messages)) {
    throw new ChatRequestError("Provide an array of messages.", 400);
  }

  if (payload.messages.length > maxMessages) {
    throw new ChatRequestError("Send at most 32 messages.", 400);
  }
  const messages = payload.messages.map(parseMessage);
  if (hasInstructionOverride(messages.map(({ content }) => content).join("\n"))) {
    throw new ChatRequestError("Ask a question about the portfolio owner's professional experience.", 400);
  }
  const last = messages.at(-1);
  if (last?.role !== "user" || Array.from(last.content).length > maxQuestionCharacters) {
    throw new ChatRequestError("End the conversation with a question of at most 500 characters.", 400);
  }

  return { messages: messages.slice(-recentMessages), question: last.content.trim() };
}

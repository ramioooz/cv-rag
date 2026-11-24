const secretPatterns = [
  /\bAIza[0-9A-Za-z_-]{20,}\b/g,
  /\bsb_secret_[0-9A-Za-z_-]+\b/g,
  /\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi,
  /\beyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g,
  /\b(?:api[_ -]?key|service[_ -]?role[_ -]?key|access[_ -]?token|refresh[_ -]?token)\s*[:=]\s*[^\s,;]+/gi,
];

function safeText(value: string) {
  let text = value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  for (const pattern of secretPatterns) text = text.replace(pattern, "[redacted]");
  return text.slice(0, 500);
}

export function adminErrorDetail(error: unknown, fallback: string) {
  const messages: string[] = [];
  let current: unknown = error;
  for (let depth = 0; depth < 3 && current instanceof Error; depth += 1) {
    if (current.message.trim()) messages.push(current.message.trim());
    current = current.cause;
  }
  const message = messages.length ? [...new Set(messages)].join(": ") : typeof error === "string" ? error : "";
  const detail = safeText(message);
  return detail || fallback;
}

export async function adminResponseError(response: Response, fallback: string) {
  let payload: unknown;
  try {
    payload = await response.clone().json();
  } catch {
    try {
      payload = await response.clone().text();
    } catch {
      return fallback;
    }
  }

  if (typeof payload === "string") {
    const detail = safeText(payload);
    return detail && !/^<!doctype|^<html/i.test(detail) ? detail : fallback;
  }
  if (!payload || typeof payload !== "object") return fallback;

  const data = payload as Record<string, unknown>;
  const parts = [data.message, data.details, data.hint, data.error]
    .filter((part): part is string => typeof part === "string" && part.trim().length > 0)
    .map(safeText);
  return parts.length ? parts.join(": ").slice(0, 500) : fallback;
}

export class BodyTooLargeError extends Error {}

export async function readLimitedBody(source: Request | Response, limit: number) {
  if (Number(source.headers.get("content-length")) > limit) {
    await source.body?.cancel();
    throw new BodyTooLargeError();
  }
  const reader = source.body?.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  if (reader) {
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > limit) {
          await reader.cancel();
          throw new BodyTooLargeError();
        }
        parts.push(value);
      }
    } finally {
      reader.releaseLock();
    }
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const part of parts) {
    bytes.set(part, offset);
    offset += part.length;
  }
  return bytes;
}

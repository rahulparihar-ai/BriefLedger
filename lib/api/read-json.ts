type JsonBody = { ok: true; body: unknown } | { ok: false; response: Response };

function failure(status: number, code: string, error: string): JsonBody {
  return { ok: false, response: Response.json({ error, code }, { status, headers: { "Cache-Control": "no-store" } }) };
}

/** Reads a JSON request body without buffering more than maxBytes. */
export async function readJsonBody(request: Request, maxBytes: number): Promise<JsonBody> {
  const mediaType = request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase();
  if (mediaType !== "application/json") return failure(415, "unsupported_media_type", "Content-Type must be application/json.");
  const tooLarge = () => failure(413, "request_too_large", `Request is over the ${Math.round(maxBytes / 1000)} KB limit.`);
  if (Number(request.headers.get("content-length") ?? 0) > maxBytes) return tooLarge();

  try {
    const reader = request.body?.getReader();
    const decoder = new TextDecoder();
    let raw = "";
    let size = 0;
    while (reader) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel();
        return tooLarge();
      }
      raw += decoder.decode(value, { stream: true });
    }
    return { ok: true, body: JSON.parse(raw + decoder.decode()) };
  } catch {
    return failure(400, "invalid_json", "Request must contain valid JSON.");
  }
}

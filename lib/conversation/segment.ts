import type { ProjectType, SourceMessage } from "@/lib/domain/types";

export type MessageSegment = Pick<SourceMessage, "id" | "projectId" | "sequence" | "speaker" | "originalText" | "createdAt">;

export function createId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  throw new Error("This browser does not support secure unique IDs.");
}

export function segmentConversation(rawText: string, projectId: string, firstSequence: number, now = new Date().toISOString(), makeId = createId): MessageSegment[] {
  const chunks = rawText.split(/\r?\n(?:[\t ]*\r?\n)+/);
  const messages: MessageSegment[] = [];
  for (const chunk of chunks) {
    if (!chunk.trim()) continue;
    const speaker = chunk.match(/^\s*([^\r\n·:>-]{1,80})\s*[·:>-]\s*/u)?.[1]?.trim() ?? "Client";
    messages.push({ id: makeId(), projectId, sequence: firstSequence + messages.length, speaker: speaker || "Unknown", originalText: chunk, createdAt: now });
  }
  return messages;
}

export async function hashSourceText(text: string): Promise<string> {
  if (!globalThis.crypto?.subtle) throw new Error("This browser cannot securely fingerprint source messages.");
  const bytes = new TextEncoder().encode(text);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function projectTypeLabel(type: ProjectType): string {
  return type;
}

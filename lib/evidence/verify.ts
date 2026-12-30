import type { EvidenceSpan, SourceMessage } from "@/lib/domain/types";

export function isClientSpeaker(speaker: string): boolean {
  return /^(client|customer|owner|business owner|founder|buyer|product owner)(?:\b|\s*\d)/iu.test(speaker.trim());
}

/** Stored flags are not trusted: a span counts only if it still matches its source message. */
export function verifyEvidenceSpans(spans: EvidenceSpan[], messages: SourceMessage[]): EvidenceSpan[] {
  const byId = new Map(messages.map((message) => [message.id, message]));
  return spans.map((span) => {
    const message = byId.get(span.messageId);
    const valid = !!message
      && message.projectId === span.projectId
      && message.originalText.slice(span.startOffset, span.endOffset) === span.quoteText
      && (!span.sourceIsClient || isClientSpeaker(message.speaker));
    return valid ? span : { ...span, selected: false, humanConfirmed: false, sourceIsClient: false };
  });
}

/** Text around a quote, so negation or hedging outside the excerpt is visible to the assessor. */
export function quoteContext(message: string, quote: string, radius = 800): string {
  const at = message.indexOf(quote);
  return at < 0 ? message : message.slice(Math.max(0, at - radius), at + quote.length + radius);
}

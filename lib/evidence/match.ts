import type { SourceMessage } from "@/lib/domain/types";

type CharSpan = { start: number; end: number };
type NormalizedText = { text: string; spans: CharSpan[] };
export type EvidenceMatch = {
  messageId: string;
  quoteText: string;
  startOffset: number;
  endOffset: number;
  matchKind: "exact" | "fuzzy";
  similarity: number;
  selected: boolean;
  humanConfirmed: boolean;
};

function normalizeWithOffsets(source: string): NormalizedText {
  let text = "";
  const spans: CharSpan[] = [];
  let sourceOffset = 0;
  for (const sourceCharacter of source) {
    const start = sourceOffset;
    sourceOffset += sourceCharacter.length;
    const normalized = sourceCharacter.normalize("NFKC").toLocaleLowerCase("en-US");
    for (const character of normalized) {
      if (/^[\p{L}\p{N}]$/u.test(character)) {
        text += character;
        for (let unit = 0; unit < character.length; unit += 1) spans.push({ start, end: sourceOffset });
      } else if (text.length > 0 && !text.endsWith(" ")) {
        text += " ";
        spans.push({ start, end: sourceOffset });
      }
    }
  }
  if (text.endsWith(" ")) {
    text = text.slice(0, -1);
    spans.pop();
  }
  return { text, spans };
}

function sourceRange(normalized: NormalizedText, start: number, end: number): { startOffset: number; endOffset: number } | null {
  if (start < 0 || end <= start || end > normalized.spans.length) return null;
  const first = normalized.spans[start];
  const last = normalized.spans[end - 1];
  if (!first || !last) return null;
  return { startOffset: first.start, endOffset: last.end };
}

export function normalizeQuote(value: string): string {
  return normalizeWithOffsets(value).text;
}

function exactMatch(quote: string, message: SourceMessage): EvidenceMatch | null {
  const normalizedQuote = normalizeQuote(quote);
  if (!normalizedQuote) return null;
  const normalizedSource = normalizeWithOffsets(message.originalText);
  const index = normalizedSource.text.indexOf(normalizedQuote);
  if (index < 0) return null;
  const range = sourceRange(normalizedSource, index, index + normalizedQuote.length);
  if (!range) return null;
  return {
    messageId: message.id,
    quoteText: message.originalText.slice(range.startOffset, range.endOffset),
    ...range,
    matchKind: "exact",
    similarity: 1,
    selected: true,
    humanConfirmed: false,
  };
}

function levenshteinSimilarity(left: string, right: string): number {
  if (left === right) return 1;
  if (!left || !right) return 0;
  const maxLength = Math.max(left.length, right.length);
  if (maxLength > 1_500) return 0;
  let previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let i = 1; i <= left.length; i += 1) {
    const current = [i];
    for (let j = 1; j <= right.length; j += 1) {
      current[j] = Math.min(current[j - 1] + 1, previous[j] + 1, previous[j - 1] + (left[i - 1] === right[j - 1] ? 0 : 1));
    }
    previous = current;
  }
  return 1 - previous[right.length] / maxLength;
}

function tokenSimilarity(left: string, right: string): number {
  const leftTokens = new Set(left.split(" ").filter(Boolean));
  const rightTokens = new Set(right.split(" ").filter(Boolean));
  if (leftTokens.size === 0 || rightTokens.size === 0) return 0;
  let overlap = 0;
  for (const token of leftTokens) if (rightTokens.has(token)) overlap += 1;
  return overlap / new Set([...leftTokens, ...rightTokens]).size;
}

function fuzzyMatches(quote: string, message: SourceMessage): EvidenceMatch[] {
  const normalizedQuote = normalizeQuote(quote);
  const queryTokens = normalizedQuote.split(" ").filter(Boolean);
  if (queryTokens.length < 3 || queryTokens.length > 90) return [];
  const normalizedSource = normalizeWithOffsets(message.originalText);
  const tokenMatches = [...normalizedSource.text.matchAll(/\S+/g)];
  const desiredCounts = [...new Set([Math.max(2, queryTokens.length - 2), queryTokens.length - 1, queryTokens.length, queryTokens.length + 1, queryTokens.length + 2])];
  const candidates: Array<{ start: number; end: number; text: string; tokenScore: number }> = [];
  for (let startIndex = 0; startIndex < tokenMatches.length; startIndex += 1) {
    for (const count of desiredCounts) {
      const first = tokenMatches[startIndex];
      const last = tokenMatches[startIndex + count - 1];
      if (!first || !last || first.index === undefined || last.index === undefined) continue;
      const start = first.index;
      const end = last.index + last[0].length;
      const windowText = normalizedSource.text.slice(start, end);
      const tokenScore = tokenSimilarity(normalizedQuote, windowText);
      if (tokenScore < 0.12) continue;
      candidates.push({ start, end, text: windowText, tokenScore });
    }
  }
  candidates.sort((left, right) => right.tokenScore - left.tokenScore || left.start - right.start);
  const matches: EvidenceMatch[] = [];
  for (const candidate of candidates.slice(0, 250)) {
      const score = Math.max(levenshteinSimilarity(normalizedQuote, candidate.text), candidate.tokenScore * 0.88);
      if (score < 0.48) continue;
      const range = sourceRange(normalizedSource, candidate.start, candidate.end);
      if (!range) continue;
      matches.push({
        messageId: message.id,
        quoteText: message.originalText.slice(range.startOffset, range.endOffset),
        ...range,
        matchKind: "fuzzy",
        similarity: Math.round(score * 1000) / 1000,
        selected: false,
        humanConfirmed: false,
      });
  }
  return matches;
}

export function locateEvidence(quote: string, messages: SourceMessage[], preferredMessageId = ""): EvidenceMatch[] {
  if (!quote.trim() || messages.length === 0) return [];
  const orderedMessages = [...messages].sort((left, right) => {
    if (left.id === preferredMessageId) return -1;
    if (right.id === preferredMessageId) return 1;
    return left.sequence - right.sequence;
  });
  for (const message of orderedMessages) {
    const match = exactMatch(quote, message);
    if (match) return [match];
  }
  const possible = orderedMessages.flatMap((message) => fuzzyMatches(quote, message));
  possible.sort((left, right) => right.similarity - left.similarity || left.startOffset - right.startOffset);
  const unique: EvidenceMatch[] = [];
  for (const match of possible) {
    if (unique.some((existing) => existing.messageId === match.messageId && Math.abs(existing.startOffset - match.startOffset) < 4)) continue;
    unique.push(match);
    if (unique.length === 3) break;
  }
  return unique;
}

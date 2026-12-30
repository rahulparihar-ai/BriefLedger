export type Redaction = { token: string; original: string };
export type RedactedMessage = { text: string; redactions: Redaction[] };

export function redactPersonalData(text: string): RedactedMessage {
  const redactions: Redaction[] = [];
  const seen = new Map<string, string>();
  let emailIndex = 0;
  let phoneIndex = 0;
  const emailMasked = text.replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/giu, (original) => {
    if (!seen.has(original)) {
      const token = `[EMAIL_${++emailIndex}]`;
      seen.set(original, token);
      redactions.push({ token, original });
    }
    return seen.get(original)!;
  });
  const mask = (input: string, label: string, pattern: RegExp, accept: (value: string) => boolean = () => true) => {
    let count = 0;
    return input.replace(pattern, (original) => {
      if (!accept(original)) return original;
      if (!seen.has(original)) {
        const token = `[${label}_${++count}]`;
        seen.set(original, token);
        redactions.push({ token, original });
      }
      return seen.get(original)!;
    });
  };
  const keyMasked = mask(emailMasked, "SECRET", /\b(?:sk-|re_|AIza|ghp_|whsec_)[A-Za-z0-9_+\/=-]{16,}/gu);
  const panMasked = mask(keyMasked, "PAN", /\b[A-Z]{5}\d{4}[A-Z]\b/gu);
  const cardMasked = mask(panMasked, "CARD", /\b\d(?:[ -]?\d){12,18}\b/gu, passesLuhn);
  const masked = cardMasked.replace(/\+?\d[\d\s().-]{7,}\d/gu, (original) => {
    const digits = original.replace(/\D/g, "");
    if (digits.length < 9 || digits.length > 15) return original;
    if (!seen.has(original)) {
      const token = `[PHONE_${++phoneIndex}]`;
      seen.set(original, token);
      redactions.push({ token, original });
    }
    return seen.get(original)!;
  });
  return { text: masked, redactions };
}

function passesLuhn(value: string): boolean {
  const digits = value.replace(/\D/g, "").split("").reverse().map(Number);
  return digits.reduce((sum, d, i) => sum + (i % 2 ? (d * 2 > 9 ? d * 2 - 9 : d * 2) : d), 0) % 10 === 0;
}

export function restoreModelQuote(quote: string, redactions: Redaction[]): string {
  return redactions.reduce((restored, entry) => restored.split(entry.token).join(entry.original), quote);
}

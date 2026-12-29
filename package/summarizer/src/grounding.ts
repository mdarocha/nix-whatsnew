/** Keeps out what the model made up: every line comes with a quote, which has to be in what the model read. */
const MIN_QUOTE_LENGTH = 6;

function normalize(text: string): string {
  return text.toLowerCase().replaceAll(/[^\p{L}\p{N}]+/gu, "");
}

/** Returns a check for quotes from anything in `data`. Spacing, punctuation and omissions marked by dots can differ. */
export function quoteCheck(data: unknown): (quote: string) => boolean {
  const strings: string[] = [];
  JSON.stringify(data, (key, value) => {
    // A quote of a list can start with its name.
    if (/\D/.test(key)) {
      strings.push(key);
    }
    if (typeof value === "string") {
      strings.push(value);
    }
    return value;
  });
  const source = normalize(strings.join("\n"));

  return (quote) => {
    const parts = quote
      .split(/\.{3}|…/)
      .map(normalize)
      .filter((part) => part.length > 0);
    return (
      parts.join("").length >= MIN_QUOTE_LENGTH &&
      parts.every((part) => source.includes(part))
    );
  };
}

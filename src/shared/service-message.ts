/** Preserve actionable service messages, but keep file paths, stack traces and gateway bodies out of the page. */
export function serviceMessage(value: unknown, fallback: string) {
  if (typeof value !== 'string' || value.length > 1024 || !value.trim()) return fallback;
  if (/[\\/<>\u0000-\u001f]|\b(?:ENOENT|EACCES|ENOTDIR|ECONNREFUSED|TypeError|SyntaxError)\b/i.test(value))
    return fallback;
  // A file may be mentioned without its directory, including next to Chinese punctuation.
  if (/\.[a-z][a-z0-9_-]*(?![a-z0-9_-])/i.test(value)) return fallback;
  return value.trim();
}

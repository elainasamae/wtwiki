export const SUGGESTION_MIN_PREFIX = 3;
export const SUGGESTION_LIMIT = 10;
export const SUGGESTION_DEBOUNCE_MS = 400;
export const SUGGESTION_PAUSE_MS = 60_000;
export const SUGGESTION_CACHE_TTL_MS = 10 * 60_000;
const SUGGESTION_CACHE_MAX = 50;

export type CachedPrefix = { prefix: string; names: string[]; at: number };
export type PrefixCache = Map<string, CachedPrefix>;

/**
 * Returns an exact cached entry, or the longest broader complete entry (fewer than `limit` names)
 * that still covers `folded`. Returns null when a fresh request is needed.
 */
export function lookupPrefixCache(
  cache: PrefixCache,
  folded: string,
  now = Date.now(),
  limit = SUGGESTION_LIMIT,
  ttlMs = SUGGESTION_CACHE_TTL_MS,
): CachedPrefix | null {
  for (const [key, entry] of cache) {
    if (now - entry.at >= ttlMs) cache.delete(key);
  }
  const exact = cache.get(folded);
  if (exact) return exact;
  for (let len = folded.length - 1; len >= SUGGESTION_MIN_PREFIX; len--) {
    const broader = cache.get(folded.slice(0, len));
    if (broader && broader.names.length < limit) return broader;
  }
  return null;
}

/** Stores a fetched prefix result in a small LRU-bounded map. */
export function storePrefixCache(
  cache: PrefixCache,
  folded: string,
  names: string[],
  now = Date.now(),
  maxEntries = SUGGESTION_CACHE_MAX,
): void {
  cache.delete(folded);
  if (cache.size >= maxEntries) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(folded, { prefix: folded, names, at: now });
}

/** Computes autocomplete backoff duration from a non-OK response, respecting `Retry-After` on 429. */
export function suggestionPauseMs(status: number, retryAfterHeader: string | null, defaultPauseMs = SUGGESTION_PAUSE_MS): number {
  if (status === 429) {
    const seconds = Number(retryAfterHeader);
    if (Number.isFinite(seconds) && seconds > 0) {
      return Math.min(Math.max(seconds * 1000, 1000), defaultPauseMs);
    }
  }
  return defaultPauseMs;
}

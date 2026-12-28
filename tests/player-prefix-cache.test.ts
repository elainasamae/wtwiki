import assert from 'node:assert/strict';
import test from 'node:test';
import {
  lookupPrefixCache,
  storePrefixCache,
  suggestionPauseMs,
  SUGGESTION_CACHE_TTL_MS,
  SUGGESTION_MIN_PREFIX,
  SUGGESTION_PAUSE_MS,
  type PrefixCache,
} from '../src/player/prefix-cache';

test('lookupPrefixCache reuses exact and broader complete prefixes within TTL', () => {
  const cache: PrefixCache = new Map();
  const t0 = 1_000_000;
  storePrefixCache(cache, 'pop', ['popPower', 'poppower', 'popPower2'], t0);
  assert.deepEqual(lookupPrefixCache(cache, 'pop', t0 + 100)?.names, ['popPower', 'poppower', 'popPower2']);
  assert.deepEqual(lookupPrefixCache(cache, 'popp', t0 + 100)?.prefix, 'pop');
  assert.equal(lookupPrefixCache(cache, 'popp', t0 + SUGGESTION_CACHE_TTL_MS), null);
  assert.equal(cache.size, 0, 'expired entries are pruned');
});

test('lookupPrefixCache does not reuse a saturated broader prefix', () => {
  const cache: PrefixCache = new Map();
  const t0 = 1_000_000;
  storePrefixCache(cache, 'ace', Array.from({ length: 10 }, (_, i) => `Ace_${i}`), t0);
  assert.equal(lookupPrefixCache(cache, 'ace_1', t0 + 100), null);
  assert.equal(lookupPrefixCache(cache, 'ace', t0 + 100)?.prefix, 'ace');
});

test('lookupPrefixCache prefers the longest complete broader prefix and ignores shorter than min prefix', () => {
  const cache: PrefixCache = new Map();
  const t0 = 1_000_000;
  storePrefixCache(cache, 'po', ['popPower'], t0);
  assert.equal(SUGGESTION_MIN_PREFIX, 3);
  assert.equal(lookupPrefixCache(cache, 'pop', t0 + 10), null);
  storePrefixCache(cache, 'pop', Array.from({ length: 10 }, (_, i) => `pop${i}`), t0);
  storePrefixCache(cache, 'popp', ['popPower'], t0);
  assert.equal(lookupPrefixCache(cache, 'poppo', t0 + 10)?.prefix, 'popp');
});

test('storePrefixCache enforces a bounded LRU size', () => {
  const cache: PrefixCache = new Map();
  storePrefixCache(cache, 'aaa', ['aaa1'], 1, 2);
  storePrefixCache(cache, 'bbb', ['bbb1'], 2, 2);
  storePrefixCache(cache, 'aaa', ['aaa2'], 3, 2);
  storePrefixCache(cache, 'ccc', ['ccc1'], 4, 2);
  assert.equal(cache.has('bbb'), false);
  assert.deepEqual(cache.get('aaa')?.names, ['aaa2']);
  assert.deepEqual(cache.get('ccc')?.names, ['ccc1']);
});

test('suggestionPauseMs respects Retry-After on 429 and falls back safely', () => {
  assert.equal(suggestionPauseMs(429, '2'), 2000);
  assert.equal(suggestionPauseMs(429, '0.2'), 1000);
  assert.equal(suggestionPauseMs(429, '120'), SUGGESTION_PAUSE_MS);
  assert.equal(suggestionPauseMs(429, null), SUGGESTION_PAUSE_MS);
  assert.equal(suggestionPauseMs(429, 'not-a-number'), SUGGESTION_PAUSE_MS);
  assert.equal(suggestionPauseMs(503, '5'), SUGGESTION_PAUSE_MS);
});

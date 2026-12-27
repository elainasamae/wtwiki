/** What a search compares: without case, spaces, dots and dashes, so that "波兰镜湖" finds "波兰 • 镜湖". */
export const searchKey = (value: unknown) => String(value ?? '').normalize('NFKC').toLowerCase().replace(/[\s·•・.,\-‐-―'’"“”()（）_/]+/g, '');

const GAP = '[\\s·•・.,\\-‐-―\'’"“”()（）_/]*';
// Cyrillic letters that look like Latin ones: the game writes some names with them (T-80U-Е1), and Russians type Т-90.
const LOOKALIKE: Record<string, string> = { а: 'a', в: 'b', е: 'e', к: 'k', м: 'm', н: 'h', о: 'o', р: 'p', с: 'c', т: 't', х: 'x' };
const plainText = (value: unknown) => String(value ?? '').normalize('NFKC').toLowerCase().replace(/[авекмнорстх]/g, (letter) => LOOKALIKE[letter]);

/**
 * Tells whether one of a vehicle's names has the typed text, however its parts are joined: "豹2a6", "t90" and "leopard-2a6"
 * find 豹 2A6, T-90 and Leopard 2A6. A gap left out counts only where the match starts with a word or a figure, so that
 * "m1" does not find BM-13.
 */
function compileMatcher(query: string, ignoreSpaces: boolean): (text: string, literal: string) => boolean {
  const typed = plainText(query).trim(), key = searchKey(typed);
  if (!typed) return () => true;
  // Market listings also allow a literal fragment to span spaces in the middle of a word or number.
  const fragment = ignoreSpaces ? compact(typed) : typed;
  if (!key) return (_, literal) => literal.includes(fragment);
  const start = /^\p{N}/u.test(key) ? '(?:^|\\P{N})' : /^[\p{Script=Latin}\p{Script=Cyrillic}]/u.test(key) ? '(?:^|[^\\p{Script=Latin}\\p{Script=Cyrillic}\\p{N}])' : '';
  const joined = new RegExp(start + [...key].map((character) => character.replace(/[\\^$*+?{}[\]|]/, '\\$&')).join(GAP), 'u');
  return (text, literal) => literal.includes(fragment) || joined.test(text);
}

const compact = (text: string) => text.replace(/\s+/gu, '');

export function searchMatcher(query: string, { ignoreSpaces = false } = {}): (...names: unknown[]) => boolean {
  if (!query.trim()) return () => true;
  const match = compileMatcher(query, ignoreSpaces);
  return (...names) => names.some(name => {
    const text = plainText(name);
    return match(text, ignoreSpaces ? compact(text) : text);
  });
}

// The market reuses the same names on every keystroke. Keep word boundaries
// for the joined match and a separate space-free form for literal fragments.
export function prepareSearchName(value: unknown) {
  const text = plainText(value);
  return { text, literal: compact(text) };
}

export function preparedMatcher(query: string) {
  const match = compileMatcher(query, true);
  return (...names: ReturnType<typeof prepareSearchName>[]) =>
    names.some(name => match(name.text, name.literal));
}

/** An ID separator by itself occurs in nearly every unit ID. Still allow literal punctuation in display names. */
export function treeMatcher(query: string) {
  const matches = searchMatcher(query);
  const includeId = !!searchKey(query);
  return (english: string | undefined, local: string | undefined, id: string) =>
    matches(english, local, includeId ? id : undefined);
}

/** Chinese and Japanese text runs on without a space after a full stop or before the next word. */
export const closeUp = <T,>(text: T) => typeof text === 'string' && /[\u3400-\u9fff]/.test(text) ? text.replace(/^ (?=[\u3400-\u9fff])/, '').replace(/。 +/g, '。') : text;

const order = new Intl.Collator(typeof document === 'undefined' ? 'zh-CN' : document.documentElement.lang || 'zh-CN', { numeric: true, sensitivity: 'base' });
/** By name as people read it: signs in front do not count, 100 comes before 1,000. */
export function sortByName<T>(items: readonly T[], name: (item: T) => unknown): T[] {
  const keys = new Map(items.map((item) => [item, String(name(item) ?? '').replace(/^[^\p{L}\p{N}]+/u, '').replace(/(\d),(?=\d{3})/g, '$1')]));
  return [...items].sort((a, b) => order.compare(keys.get(a)!, keys.get(b)!));
}

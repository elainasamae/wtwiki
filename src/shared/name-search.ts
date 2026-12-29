// Searching lists by the names a reader can know an entry by (the shown name, the vehicle's Chinese, English and
// page-language names), each name on its own and never by an internal id. What separates the words may be left out
// ("红23", "leopard2a6", "f16" for F-16), but the end of one word never runs into the next: "maus" is not in
// "Oklahoma USA", "f16" not in "VF-161".

/** A name in lower case without its separators; `joins` are the places where they were. */
export interface SearchKey { text: string; joins: number[] }

const SPACES = /\s+/u;
// Loose: punctuation and symbols separate words too (F-16 = F16), after NFKC (full-width letters).
const MARKS = /[\s\p{P}\p{S}]+/u;
const LETTER = /[\p{L}\p{N}]/u;
// Written without spaces between words: every character may begin one.
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;

export function searchKey(value: string, loose = false): SearchKey {
  let text = '';
  const joins: number[] = [];
  for (const word of (loose ? value.normalize('NFKC') : value).toLowerCase().split(loose ? MARKS : SPACES)) {
    if (!word) continue;
    if (text) joins.push(text.length);
    text += word;
  }
  return { text, joins };
}

/** What was typed, in the form of the keys. */
export const searchQuery = (value: string, loose = false) => searchKey(value, loose).text;

const startsWord = ({ text, joins }: SearchKey, at: number) =>
  at === 0 || joins.includes(at) || !LETTER.test(text[at - 1]) || UNSPACED.test(text[at - 1]) || UNSPACED.test(text[at]);

/** Whether the name holds the query; across a left-out separator only from the start of a word. */
export function found(key: SearchKey, query: string) {
  for (let at = key.text.indexOf(query); at >= 0; at = key.text.indexOf(query, at + 1)) {
    if (!key.joins.some((join) => join > at && join < at + query.length) || startsWord(key, at)) return true;
  }
  return false;
}

/** A filter of vehicle rows: whether one of the names holds what was typed (punctuation left out); all if nothing is. */
export function namesMatch(names: (string | null | undefined)[], typed: string) {
  const query = searchQuery(typed, true);
  return !query || names.some((name) => !!name && found(searchKey(name, true), query));
}

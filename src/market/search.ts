// The market's search box (src/shared/name-search.ts): an item is found by the name the list shows, the market's own
// name, the vehicle's names and the official English one, each on its own. Only spaces may be left out here:
// "F-16" and "Pz.Kpfw." are searched as written.
import { searchKey } from '../shared/name-search';

export { found, searchKey, searchQuery, type SearchKey } from '../shared/name-search';

/**
 * The market's key of an item is its English name ("MiG-15bis: Red 23", "items_M60 AMBT (USA)"), the game's id with a
 * number ("id20347_crocodile_jaws") or, for skins made by players, only a number ("ugcitem_1002277").
 */
export function englishName(hash: string) {
  if (/^ugcitem_\d+$/i.test(hash)) return '';
  const id = /^id\d+_(.+)$/i.exec(hash);
  return id ? id[1].replace(/_+/g, ' ').trim() : hash.replace(/^items_/i, '');
}

export function searchKeys(names: (string | null | undefined)[], hash: string) {
  const all = new Set([...names, englishName(hash)].filter((name): name is string => !!name?.trim()));
  return [...all].map((name) => searchKey(name));
}

import type { JsonObject } from './types';
import { detailWords } from './detailWords';

export function loadoutName(weapon: JsonObject, chinese: boolean): string {
  const original = typeof weapon.name === 'string' ? weapon.name : '—';
  if (!chinese) return original;
  return detailWords.chineseStore(typeof weapon.name_zh === 'string' && weapon.name_zh ? weapon.name_zh : original);
}

const normalizeSearch = (value: string) =>
  value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s\-_.]/g, '');

export function matchesLoadout(weapon: JsonObject, query: string, displayed = ''): boolean {
  const term = normalizeSearch(query);
  return [displayed, loadoutName(weapon, true), loadoutName(weapon, false)].some((name) =>
    normalizeSearch(name).includes(term),
  );
}

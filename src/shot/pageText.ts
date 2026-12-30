// Texts of the models page that are not in the shared message files: the round's data sheet (ammo-texts.json) and what
// the simulation says about a broken core, a worn penetrator and parts hit between the outer plates (shot-texts.json).
import { siteLanguage, uiText } from '../shared/site-language';
import ammoTexts from './ammo-texts.json';
import shotTexts from './shot-texts.json';

type Texts = Partial<Record<typeof siteLanguage, string>>;
const fill = (text: string, values: (string | number)[]) => text.replace(/\{(\d+)\}/g, (_, i) => String(values[Number(i)] ?? ''));

export function ammoText(key: keyof typeof ammoTexts, ...values: (string | number)[]) {
  const texts: Texts = ammoTexts[key];
  return fill(texts[siteLanguage] ?? texts.en ?? key, values);
}
export function shotText(key: keyof typeof shotTexts, ...values: (string | number)[]) {
  const texts: Texts = shotTexts[key];
  return fill(texts[siteLanguage] ?? texts.en ?? key, values);
}

/** A phrase that starts a clause in the log: capitalised in the languages that do so. */
export function clause(text: string) {
  const shown = uiText(text);
  return shown !== text && !/^(?:zh|ja|ko)/.test(siteLanguage) ? shown.charAt(0).toLocaleUpperCase() + shown.slice(1) : shown;
}
/** Text in brackets behind another one: full-width in Chinese and Japanese, with a space in the other languages. */
export const bracketed = (text: string | number) => (/^(?:zh|ja)/.test(siteLanguage) ? `（${text}）` : ` (${text})`);
export const listSeparator = () => (/^(?:zh|ja)/.test(siteLanguage) ? '；' : '; ');

/** One part's damage in the log. Chinese takes the verb with 被 (`verb`), the other languages the plain state. */
export function damageText(part: string, state: string, damage: number, durability: number, verb = state) {
  if (siteLanguage === 'zh') return `${part}${verb}（伤害 ${damage} / 耐久 ${durability}）`;
  const colon = /^(?:zh|ja)/.test(siteLanguage) ? '：' : ': ';
  const numbers = `${shotText('damage')} ${damage} / ${shotText('durability')} ${durability}`;
  return uiText(part) + colon + uiText(state) + bracketed(numbers);
}

/** A part's name; "left" and "right" go where the language puts them. */
export function partText(name: string) {
  const shown = uiText(name);
  if (shown !== name) return shown;
  if (name === '弹药架') return shotText('ammoRack');
  const side = /^(左侧|右侧)(.+)$/.exec(name);
  return side && siteLanguage !== 'zh' ? shotText(side[1] === '左侧' ? 'leftSide' : 'rightSide', uiText(side[2])) : shown;
}

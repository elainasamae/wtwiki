import messages from './english.json';

export const englishWorkshop = typeof document !== 'undefined' && document.documentElement.lang === 'en';
const english: Record<string, string> = messages;

/** Only editor labels are translated. Vehicle IDs and user-entered text stay intact. */
export function paintText(label: string) {
  return englishWorkshop && Object.hasOwn(english, label) ? english[label] : label;
}

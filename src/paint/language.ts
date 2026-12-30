import messages from './english.json';
import {
  isChineseLanguage,
  isSiteLanguage,
  languageStorageKey,
  splitLanguagePath,
} from '../shared/site-locales';

function detectEnglishWorkshop(): boolean {
  if (typeof window !== 'undefined') {
    try {
      const url = new URL(window.location.href);
      const pathname = url.pathname.replace(/\/index\.html$/, '/').replace(/\/?$/, '/');
      const { language: pathLang } = splitLanguagePath(pathname);
      // Explicit URL language prefix (/en/paint/, /de/paint/, /ru/paint/, etc.) always wins.
      if (pathLang !== 'zh') return !isChineseLanguage(pathLang);
      // Explicit ?lang= query parameter on bare /paint/.
      const queryLang = url.searchParams.get('lang');
      if (isSiteLanguage(queryLang)) return !isChineseLanguage(queryLang);
      // Unified site language preference in localStorage.
      let saved: string | null = null;
      try {
        saved =
          window.localStorage.getItem(languageStorageKey) ??
          window.localStorage.getItem('wt-site-lang');
      } catch {
        // Storage can be unavailable in private browsing.
      }
      if (isSiteLanguage(saved)) return !isChineseLanguage(saved);
      // Arriving at bare /paint/ from a non-Chinese prefixed page (e.g. /de/ or /ru/ sidebar link).
      if (typeof document !== 'undefined' && document.referrer) {
        try {
          const ref = new URL(document.referrer);
          if (ref.origin === url.origin) {
            const { language: refLang } = splitLanguagePath(
              ref.pathname.replace(/\/index\.html$/, '/').replace(/\/?$/, '/'),
            );
            if (refLang !== 'zh') return !isChineseLanguage(refLang);
          }
        } catch {
          // Ignore malformed referrer URLs.
        }
      }
    } catch {
      // Fall back to document language below.
    }
  }
  const htmlLang = typeof document !== 'undefined' ? document.documentElement.lang : '';
  return !!htmlLang && !htmlLang.toLowerCase().startsWith('zh');
}

export const englishWorkshop = detectEnglishWorkshop();
const english: Record<string, string> = messages;

/** Only editor labels are translated. Vehicle IDs and user-entered text stay intact. */
export function paintText(label: string) {
  return englishWorkshop && Object.hasOwn(english, label) ? english[label] : label;
}

const translatedAttributes = ['title', 'aria-label', 'placeholder', 'alt'] as const;

function translateFragment(node: Node) {
  if (node.nodeType === 3) {
    const raw = node.nodeValue ?? '';
    const key = raw.trim();
    if (key && Object.hasOwn(english, key)) {
      node.nodeValue = raw.replace(key, () => english[key]);
    }
    return;
  }
  if (node.nodeType === 1) {
    const el = node as Element;
    for (const attr of translatedAttributes) {
      const value = el.getAttribute(attr);
      if (!value) continue;
      const key = value.trim();
      if (Object.hasOwn(english, key)) {
        el.setAttribute(attr, value.replace(key, () => english[key]));
      }
    }
    if (el.tagName === 'TEMPLATE') {
      translateFragment((el as HTMLTemplateElement).content);
    }
  }
  for (let child = node.firstChild; child; child = child.nextSibling) {
    translateFragment(child);
  }
}

/** Ensures static HTML labels match the resolved Paint Workshop language even when served from Chinese HTML. */
export function applyPaintLanguage() {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = englishWorkshop ? 'en' : 'zh-CN';
  if (!englishWorkshop) return;
  if (Object.hasOwn(english, document.title.trim())) {
    document.title = english[document.title.trim()];
  }
  for (const container of document.querySelectorAll('.paint-app, #ink, .paint-dialog')) {
    translateFragment(container);
  }
}

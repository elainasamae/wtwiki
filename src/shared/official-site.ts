import { siteLanguage, type SiteLanguage } from './site-language';

/** The official site's own language in its addresses (warthunder.com/<code>/…): one Chinese, no Japanese pages. */
const OFFICIAL_LANGUAGE: Record<SiteLanguage, string> = {
  zh: 'zh', 'zh-TW': 'zh', en: 'en', ru: 'ru', de: 'de', fr: 'fr', es: 'es', pt: 'pt', pl: 'pl', ja: 'en', ko: 'ko',
};

/** A page of warthunder.com in this page's language; `path` starts after the language, e.g. '/community/…'. */
export function officialSiteUrl(path: string) {
  return `https://warthunder.com/${OFFICIAL_LANGUAGE[siteLanguage]}${path}`;
}

/** The same official page in this page's language, for addresses the server writes in one language. */
export function inSiteLanguage(href: string) {
  return href.replace(/^https:\/\/warthunder\.com\/[a-z]{2}(?=\/)/, `https://warthunder.com/${OFFICIAL_LANGUAGE[siteLanguage]}`);
}

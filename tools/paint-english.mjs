import messages from '../src/paint/english.json' with { type: 'json' };

// Both the standalone editor and the main website use the same HTML and English labels.
export function englishPaintPage(page) {
  const translate = text => {
    const key = text.trim();
    if (!Object.hasOwn(messages, key)) return text;
    return text.replace(key, () => messages[key].replaceAll('&', '&amp;').replaceAll('"', '&quot;'));
  };
  return page
    .replace('<html lang="zh-CN"', '<html lang="en"')
    .replace('https://wtwikiapp.com/paint/', 'https://wtwikiapp.com/en/paint/')
    .replace(/>([^<>]+)</g, (_, text) => '>' + translate(text) + '<')
    .replace(/(title|aria-label|placeholder|alt)="([^"]+)"/g, (_, attr, text) => attr + '="' + translate(text) + '"')
    .replace(/<a id="paint-language"[^>]*>EN<\/a>/, '<a id="paint-language" href="/paint/" lang="zh-CN" title="简体中文">中文</a>');
}

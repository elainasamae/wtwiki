// The site around the paint workshop: sidebar, theme and controls come from the files the live site uses right now, so the
// workshop never carries a copy of its own. Read from the feedback page, the smallest one with everything.
const SITE = 'https://wtwikiapp.com';

const FALLBACK_SIDEBAR_SCRIPT = `<script>try{if(localStorage.getItem('wt-sidebar')==='collapsed')document.documentElement.dataset.sidebar='collapsed'}catch{}</script>`;

export async function paintShell() {
  const page = await (
    await fetch(`${SITE}/feedback/`, { headers: { 'User-Agent': 'Mozilla/5.0 Chrome/140.0' } })
  ).text();
  const one = (pattern) => {
    const found = page.match(pattern);
    if (!found) throw Error(`The feedback page has no ${pattern}`);
    return found[0];
  };
  const optional = (pattern) => page.match(pattern)?.[0] ?? null;
  const header = one(/\/assets\/[\w.-]*SiteHeader-[\w-]+\.js/);
  const styles = new Set();
  for (const name of ['(?:release-)?SiteHeader', 'wt-language', 'wt-controls', 'wt-tablet', 'wt-workbench']) {
    const match = optional(RegExp(`/assets/${name}-[\\w-]+\\.css`));
    if (match) styles.add(match);
  }
  if (!styles.size) {
    for (const match of page.matchAll(/href="(\/assets\/[^"]+\.css)"/g)) styles.add(match[1]);
  }
  const scripts = [];
  for (const name of ['wt-controls', 'wt-(?:nav-mio|nav-clear|sidebar)', 'wt-glass', 'wtwiki-chat']) {
    const match = optional(RegExp(`/assets/${name}(?:-[\\w-]+)?\\.js`));
    if (match) scripts.push(`<script defer src="${match}"></script>`);
  }
  const importmap = optional(/<script type="importmap">.*?<\/script>/s);
  const sidebarScript = optional(/<script>try\{if\(localStorage\.getItem\('wt-sidebar'\).*?<\/script>/s) ?? FALLBACK_SIDEBAR_SCRIPT;
  return [
    ...(importmap ? [importmap] : []),
    `<script>try{localStorage.getItem('wt-theme')||localStorage.setItem('wt-theme','light');document.documentElement.dataset.theme=localStorage.getItem('wt-theme')==='dark'||(localStorage.getItem('wt-theme')==='system'&&matchMedia('(prefers-color-scheme: dark)').matches)?'dark':'light'}catch{document.documentElement.dataset.theme='light'}</script>`,
    sidebarScript,
    `<link rel="modulepreload" crossorigin href="${header}" />`,
    '<link rel="icon" type="image/svg+xml" href="/favicon.svg?v=3" />',
    '<link rel="apple-touch-icon" href="/apple-touch-icon.png?v=3" />',
    '<link rel="stylesheet" href="/fonts/vehicle-names.css" />',
    ...[...styles].map((href) => `<link rel="stylesheet" href="${href}" />`),
    ...scripts,
    // Mount the unified SiteHeader (with 3-group SiteNavigation, language picker, theme switch, and AI assistant entry).
    // j: the JSX runtime, S: SiteHeader, a: renderSite.
    `<script type="module">import * as h from "${header}";const fn=h.a||h.renderSite,S=h.S||h.SiteHeader,j=h.j;if(fn&&S&&j)fn(j.jsx(S,{current:"/paint/"}))</script>`,
  ].join('\n    ');
}

/** The page with the site around it and the addresses of the built files. */
export async function paintPage(html, { script, style }) {
  const out = html
    .replace('<!--shell-->', await paintShell())
    .replace('/src/paint/main.ts', script)
    .replace('/src/paint/paint.css', style);
  if (out.includes('/src/paint/') || out.includes('<!--shell-->'))
    throw Error('A placeholder of the page is left');
  return out;
}

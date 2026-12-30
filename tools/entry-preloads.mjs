// The inline bootstrap executes before the app discovers its first requests.
// Inputs from the address bar are allowlisted; only build-time paths can be preloaded.
function start(page, options) {
  const query = new URLSearchParams(location.search);
  const hint = (url) => {
    const link = document.createElement('link');
    link.rel = 'preload';
    link.as = 'fetch';
    link.crossOrigin = 'anonymous';
    link.href = url;
    document.head.appendChild(link);
  };
  if (page === 'winrates') {
    const params = new URLSearchParams();
    if (options.interval) params.set('interval', '1');
    // Same order as the page's own request: only an equal address is answered from the preload.
    const difficulty = query.get('difficulty');
    if (['arcade', 'simulation'].includes(difficulty)) params.set('difficulty', difficulty);
    if (query.get('view') === 'air') params.set('mode', 'air');
    const month = query.get('month');
    if (/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) params.set('month', month);
    hint('/stats/nation-winrates.json' + (params.size ? '?' + params : ''));
  } else if (page === 'gamedata') {
    const value = query.get('dataset');
    const dataset = ['vehicles', 'era'].includes(value) ? value : 'ammunition';
    hint('/datamine/' + dataset + '/index.json');
    hint('/vehicle-names-zh.json');
  } else {
    if (navigator.connection?.saveData) return;
    if (page === 'paint') {
      if (query.get('vehicle') && query.get('vehicle') !== 'ussr_2s38') return;
    } else {
      const kind = query.get('kind');
      if (kind === 'aviation' || kind === 'helicopter') {
        hint('/shot/aircraft/index.json');
        return;
      }
      if (query.get('t') && query.get('t') !== options.id) return;
    }
    if (options.model) hint(options.model);
  }
}

export function entryPreloads(page, options = {}) {
  const paths = {
    home: ['/api/market/overview?days=18', '/api/market/items?top=5'],
    market: ['/api/market/overview', '/api/market/items'],
  };
  if (Object.hasOwn(paths, page)) {
    return paths[page].map(url =>
      '<link rel="preload" as="fetch" crossorigin href="' + url + '">').join('\n');
  }
  if (!['gamedata', 'winrates', 'models', 'paint'].includes(page)) return '';
  if (page === 'paint' && !options.model) return '';
  const args = JSON.stringify([page, options]).replaceAll('<', '\\u003c');
  return '<script>(' + start.toString() + ')(...' + args + ')</script>';
}

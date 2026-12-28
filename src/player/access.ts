import { siteLocale, splitLanguagePath } from '../shared/site-locales';

// The page can also be served as a static preview. Wait for an explicit grant before any lookup.
export async function canQueryPlayers() {
  try {
    const response = await fetch('/api/player-access', {
      credentials: 'same-origin', cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(15000),
    });
    return response.status === 204;
  } catch {
    return false;
  }
}

export function leavePlayerPage() {
  const { language } = splitLanguagePath(location.pathname);
  location.replace(siteLocale(language).prefix + '/winrates/');
}

export async function playerRequest(url: string, signal: AbortSignal) {
  const response = await fetch(url, { credentials: 'same-origin', cache: 'no-store', redirect: 'error', signal });
  if (response.status === 403) leavePlayerPage();
  return response;
}

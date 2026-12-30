import { useEffect, type RefObject } from 'react';
import { localizedSiteHref, siteLanguage, uiText, type SiteLanguage } from '../shared/site-language';

export type PlayerMode = 'replays' | 'player';

type LocaleMap = Record<Exclude<SiteLanguage, 'zh'>, string>;

const LOCAL_LABELS: Record<string, LocaleMap> = {
  单局回放: {
    'zh-TW': '單局重播',
    en: 'Battle Replays',
    ru: 'Повторы боёв',
    de: 'Wiederholungen',
    fr: 'Replays de bataille',
    es: 'Repeticiones',
    pt: 'Replays de batalha',
    pl: 'Powtórki bitew',
    ja: '単戦リプレイ',
    ko: '단일 리플레이',
  },
  玩家统计: {
    'zh-TW': '玩家統計',
    en: 'Player Statistics',
    ru: 'Статистика игроков',
    de: 'Spielerstatistiken',
    fr: 'Statistiques des joueurs',
    es: 'Estadísticas de jugadores',
    pt: 'Estatísticas de jogadores',
    pl: 'Statystyki graczy',
    ja: 'プレイヤー統計',
    ko: '플레이어 통계',
  },
  页面模式: {
    'zh-TW': '頁面模式',
    en: 'View mode',
    ru: 'Режим просмотра',
    de: 'Ansichtsmodus',
    fr: "Mode d'affichage",
    es: 'Modo de vista',
    pt: 'Modo de visualização',
    pl: 'Tryb widoku',
    ja: '表示モード',
    ko: '보기 모드',
  },
};

/** Translates strings via site-messages first, falling back to local 11-language labels. */
export function replayUiText(zh: string): string {
  const translated = uiText(zh);
  if (siteLanguage === 'zh' || translated !== zh) return translated;
  const local = LOCAL_LABELS[zh];
  return local ? local[siteLanguage] : zh;
}

export function isEmbedMode(): boolean {
  if (typeof location === 'undefined') return false;
  return new URLSearchParams(location.search).get('wt_embed') === '1';
}

export function buildModeUrl(target: PlayerMode, nickname: string, embed = false): string {
  const base = localizedSiteHref(target === 'replays' ? '/replays/' : '/player/');
  const url = new URL(base, location.origin);
  const current = new URLSearchParams(location.search);
  const lang = current.get('lang');
  if (lang && !url.searchParams.has('lang')) url.searchParams.set('lang', lang);
  const trimmed = nickname.trim();
  if (trimmed) url.searchParams.set('nickname', trimmed);
  if (embed) url.searchParams.set('wt_embed', '1');
  else url.searchParams.delete('wt_embed');
  return `${url.pathname}${url.search}`;
}

export function postEmbedNickname(nickname: string): void {
  if (!isEmbedMode() || typeof window === 'undefined' || window.parent === window) return;
  try {
    window.parent.postMessage({ type: 'wt-embed-nickname', nickname }, location.origin);
  } catch {
    /* cross-origin parent */
  }
}

/** Runs inside an embedded (?wt_embed=1) page to hide chrome and report content height. */
export function useEmbedChild(mainRef: RefObject<HTMLElement | null>, embed: boolean): void {
  useEffect(() => {
    if (!embed) return;
    document.documentElement.dataset.wtEmbed = '1';
    const sendHeight = () => {
      if (window.parent === window) return;
      const el = mainRef.current ?? document.body;
      const height = Math.ceil(Math.max(el.scrollHeight, el.getBoundingClientRect().height)) + 24;
      try {
        window.parent.postMessage({ type: 'wt-embed-height', height }, location.origin);
      } catch {
        /* ignore */
      }
    };
    sendHeight();
    const target = mainRef.current ?? document.body;
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(sendHeight) : null;
    ro?.observe(target);
    window.addEventListener('resize', sendHeight);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', sendHeight);
      delete document.documentElement.dataset.wtEmbed;
    };
  }, [embed, mainRef]);
}

/** Runs inside the host page to sync theme, auto-resize, and receive nickname updates from the embedded iframe. */
export function useEmbedParent(
  iframeRef: RefObject<HTMLIFrameElement | null>,
  active: boolean,
  onNickname?: (nickname: string) => void,
): { onFrameLoad: () => void } {
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== location.origin) return;
      const data = event.data as { type?: string; height?: number; nickname?: string } | null;
      if (!data || typeof data !== 'object') return;
      if (data.type === 'wt-embed-height' && typeof data.height === 'number' && Number.isFinite(data.height)) {
        const frame = iframeRef.current;
        if (frame && event.source === frame.contentWindow) {
          frame.style.height = `${Math.max(520, Math.ceil(data.height))}px`;
        }
      } else if (data.type === 'wt-embed-nickname' && typeof data.nickname === 'string' && onNickname) {
        const frame = iframeRef.current;
        if (frame && event.source === frame.contentWindow) onNickname(data.nickname);
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [iframeRef, onNickname]);

  useEffect(() => {
    if (!active) return;
    const syncTheme = () => {
      try {
        const doc = iframeRef.current?.contentDocument;
        if (!doc) return;
        const theme = document.documentElement.dataset.theme;
        if (theme) {
          doc.documentElement.dataset.theme = theme;
          doc.documentElement.style.colorScheme = theme;
        }
      } catch {
        /* ignore */
      }
    };
    syncTheme();
    const mo = new MutationObserver(syncTheme);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => mo.disconnect();
  }, [active, iframeRef]);

  const onFrameLoad = () => {
    try {
      const frame = iframeRef.current;
      const doc = frame?.contentDocument;
      if (!frame || !doc) return;
      const theme = document.documentElement.dataset.theme;
      if (theme) {
        doc.documentElement.dataset.theme = theme;
        doc.documentElement.style.colorScheme = theme;
      }
      const main = doc.querySelector('main') ?? doc.body;
      const height = Math.ceil(Math.max(main.scrollHeight, main.getBoundingClientRect().height)) + 24;
      if (height > 0) frame.style.height = `${Math.max(520, height)}px`;
    } catch {
      /* ignore */
    }
  };

  return { onFrameLoad };
}

/**
 * Native React segmented tab switcher shared by /replays/ and /player/.
 * Uses the exact tech-tree liquid-glass pill markup (.mode-tabs) so glass-tabs.ts
 * handles smooth gliding and dragging without mutating React's DOM.
 */
export function PlayerModeTabs({
  active,
  onSelect,
}: {
  active: PlayerMode;
  onSelect: (mode: PlayerMode) => void;
}) {
  return (
    <div className="mode-tabs wt-ia-tabs" role="group" aria-label={replayUiText('页面模式')}>
      <button
        type="button"
        aria-pressed={active === 'replays'}
        onClick={() => onSelect('replays')}
      >
        {replayUiText('单局回放')}
      </button>
      <button
        type="button"
        aria-pressed={active === 'player'}
        onClick={() => onSelect('player')}
      >
        {replayUiText('玩家统计')}
      </button>
    </div>
  );
}

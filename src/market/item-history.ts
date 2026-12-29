import { revealMarketDetail } from '../shared/tablet';

export type Tab = 'all' | 'gainers' | 'losers' | 'fav';
export type SortKey = 'name' | 'price' | 'change' | 'changeAmount' | 'buyPrice' | 'depth' | 'buyDepth';
export interface ListFilters {
  tab: Tab;
  sort: { key: SortKey; dir: 1 | -1 };
  /** The order chosen inside 涨幅榜 or 跌幅榜; none: the list's own. */
  rankSort?: { key: SortKey; dir: 1 | -1 } | null;
  period: 'change24' | 'change7d';
  search: string;
  page: number;
  kind: string;
  branch: string;
  country: string;
}

// Keep a snapshot with this visit only. A shared item URL has no private search or watchlist state.
export const initialFilters: ListFilters | undefined = history.state?.marketFilters;

// An open item is one step of the browser's history above the list: Back closes it, and the next item takes its
// place, so leaving the page never takes more than two steps. The step remembers where the list was scrolled to.
let listTop: number = history.state?.marketList ?? 0;
let show: (id: number | null) => void = () => {};

export function itemInAddress() {
  const raw = new URLSearchParams(location.search).get('item');
  if (!raw || !/^\d+$/.test(raw)) return null;
  const id = Number(raw);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}
let linked = itemInAddress() !== null;
/** The link had an item that no item can have (?item=abc). */
export const unreadableLink = !linked && new URLSearchParams(location.search).has('item');
export const openedByLink = () => linked;

// The search stands in the address of the list (?q=), so a reload and a shared link show the same items. The address of
// an item does not have it: there the snapshot above brings it back.
export const SEARCH_LENGTH = 100;
const searchInAddress = () => (new URLSearchParams(location.search).get('q') ?? '').slice(0, SEARCH_LENGTH);
export const initialSearch = linked ? (initialFilters?.search ?? searchInAddress()) : searchInAddress();
/** Keeps the list as it stands with this step of the history: a reload brings back its ranking, order and page as well. */
export function keepList(filters: ListFilters) {
  const state = history.state;
  const next = address(itemInAddress(), filters.search);
  if (location.href === next.href && JSON.stringify(state?.marketFilters) === JSON.stringify(filters)) return;
  history.replaceState({ ...state, marketFilters: filters }, '', next);
}

function address(id: number | null, search = '') {
  const url = new URL(location.href);
  if (id === null) {
    url.searchParams.delete('item');
    const text = search.trim().slice(0, SEARCH_LENGTH);
    if (text) url.searchParams.set('q', text);
    else url.searchParams.delete('q');
  } else {
    url.searchParams.set('item', String(id));
    url.searchParams.delete('q');
  }
  return url;
}

function changed() {
  const id = itemInAddress();
  const detail = document.querySelector('.market-detail')?.getBoundingClientRect();
  const board = document.querySelector('.market-board')?.getBoundingClientRect();
  // On narrow screens the item lies below the list: from there the page returns to the row it was opened from.
  const back =
    id === null &&
    detail &&
    board &&
    detail.top >= board.bottom - 1 &&
    detail.top < innerHeight - 40;
  show(id);
  if (back) requestAnimationFrame(() => scrollTo(0, listTop));
  if (id !== null) requestAnimationFrame(revealMarketDetail);
}

/** Calls back with the item in the address whenever Back, Forward or closeItem() changed it. */
export function followItem(callback: typeof show) {
  show = callback;
  if (unreadableLink) history.replaceState(history.state, '', address(null, initialSearch));
  // Beside the item the list never went away: the browser must not scroll it when it comes back.
  history.scrollRestoration = 'manual';
  addEventListener('popstate', changed);
  return () => removeEventListener('popstate', changed);
}

export function openItem(id: number, marketFilters: ListFilters) {
  linked = false;
  listTop = scrollY;
  const step = { ...history.state, marketList: listTop, marketFilters };
  if (history.state?.marketList !== undefined) history.replaceState(step, '', address(id));
  else {
    // A link straight to an item has no list behind it yet.
    history.replaceState({ ...history.state, marketFilters }, '', address(null, marketFilters.search));
    history.pushState(step, '', address(id));
  }
}

/** The same as Back; the item of a link has no list behind it and gives its own step to the list. */
export function closeItem() {
  if (history.state?.marketList !== undefined) return history.back();
  replaceWithList(history.state?.marketFilters?.search ?? initialSearch);
}

/** A stale item restored on reload must not send the visitor back to a different page. */
export function replaceWithList(search: string) {
  linked = false;
  history.replaceState({ ...history.state, marketList: undefined }, '', address(null, search));
  changed();
}

/** Brings the item of a link into view once it is there, unless the reader has scrolled by then. */
export function revealLinked() {
  if (linked && !scrollY) requestAnimationFrame(revealMarketDetail);
  linked = false;
}

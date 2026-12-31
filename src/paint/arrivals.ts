import type { Refit } from './armor';
/** Vehicles that the server has added since this page was built (wt-exterior-sync, paint.mjs). */
type Arrivals = {
  ground: Record<string, { name: string; rank?: number; file: string; bindings: Record<string, string>; camo?: string | Record<string, string> }>;
  armor: Record<string, { source: string; file: string; refits: Refit[] }>;
  aircraft: Record<string, [string, string, number, 0 | 1, string, Record<string, string>, Record<string, string>?]>;
  images: Record<string, [string, number, number, string?]>;
  parts: Record<string, string>;
  english: Record<string, string>;
};
const none: Arrivals = { ground: {}, armor: {}, aircraft: {}, images: {}, parts: {}, english: {} };
async function load(): Promise<Arrivals> {
  try {
    const response = await fetch('/shot/paint/arrivals.json', { signal: AbortSignal.timeout(6000) });
    if (response.ok) return { ...none, ...((await response.json()) as Partial<Arrivals>) };
  } catch {
    // The page works without them.
  }
  return none;
}
export const arrivals = typeof document === 'undefined' ? none : await load();

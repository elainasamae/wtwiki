import type { BattlePerformance, Replay, ReplayQuery, ReplayResult, ReplayUpdate } from './core';
import { availableReplays } from './available-replays';
import { replayTimeoutMs } from './core';
import { recentReplays } from './recent-replays';
import { withCardFields } from './card';

// One bounded request sends validated scoreboards first, then slower packet details.
// Downloads stay at three concurrent battles; a slow battle never hides ready cards.
export function streamReplayResults(
  query: ReplayQuery,
  loadPage: (page: number, limit: number, signal: AbortSignal) => Promise<Replay[]>,
  loadPerformance: (
    item: Replay,
    summary: boolean,
    signal: AbortSignal,
  ) => Promise<BattlePerformance>,
  filtered: boolean,
  showStats: boolean,
  requestSignal: AbortSignal,
  now = Date.now,
  /** Which usable scoreboards to keep when filtering (nation / vehicle); default: any usable one. */
  matches?: (performance: BattlePerformance) => boolean,
  scanLimit?: number,
  batches = false,
) {
  const controller = new AbortController();
  const signal = AbortSignal.any([requestSignal, controller.signal]);
  let cancel = () => controller.abort();
  const body = new ReadableStream<Uint8Array>({
    start(writer) {
      let closed = false;
      const emit = (value: ReplayUpdate) => {
        if (!closed && !requestSignal.aborted)
          writer.enqueue(new TextEncoder().encode(JSON.stringify(value) + '\n'));
      };
      const timer = setTimeout(() => controller.abort(), replayTimeoutMs(query.limit, filtered));
      const heartbeat = setInterval(() => emit({ type: 'ping' }), 10000);
      const cleanup = () => {
        clearTimeout(timer);
        clearInterval(heartbeat);
        signal.removeEventListener('abort', onAbort);
      };
      const onAbort = () => {
        if (closed) return;
        // Some downloads resolve with an unavailable score on abort. End the stream
        // here so those workers cannot turn a timeout into a successful final result.
        if (!requestSignal.aborted)
          emit({ type: 'error', error: '部分战绩读取超时，已显示读取成功的结果，可稍后重新查询。' });
        cancel();
        writer.close();
      };
      cancel = () => {
        closed = true;
        controller.abort();
        cleanup();
      };
      signal.addEventListener('abort', onAbort, { once: true });
      if (signal.aborted) return onAbort();
      const run = async () => {
        const result: ReplayResult = {
          nickname: query.nickname,
          fetchedAt: new Date(now()).toISOString(),
          items: [],
        };
        const stats = new Map<string, BattlePerformance>();
        const update = (phase: 'stats' | 'details', loaded: number, changed?: Replay, fresh?: Replay[]) => {
          // Only opted-in clients can append pages. Older clients still get full snapshots.
          const batch = batches && fresh && fresh.length < result.items.length ? fresh : undefined;
          const items = batch ?? result.items;
          for (const item of changed ? [changed] : items) {
            const value = stats.get(item.id);
            if (value) {
              item.roomBattleRating = value.roomBattleRating ?? null;
              item.roomBattleRatingEstimated = value.roomBattleRatingEstimated;
              item.playerCountries = value.playerCountries ?? [];
            }
          }
          const total = phase === 'stats' ? query.limit : result.items.length;
          if (changed) {
            emit({ type: 'patch', item: changed, performance: showStats ? stats.get(changed.id) : undefined,
              phase, loaded, total });
            return;
          }
          const value = batch ? { ...result, items } : result;
          if (showStats) value.battlePerformances = items.flatMap((i) => stats.get(i.id) ?? []);
          if (batch) emit({ type: 'batch', value, phase: 'stats', loaded, total });
          else emit({ type: 'result', value, phase, loaded, total });
        };
        const read = async (item: Replay, summary: boolean) => {
          const value = await loadPerformance(item, summary, signal);
          if (signal.aborted) return;
          const prior = stats.get(item.id);
          // Optional-detail download failures cannot erase an already verified score.
          stats.set(
            item.id,
            !summary && value.status === 'unavailable' && prior?.status === 'available'
              ? { ...prior, detailsPending: false }
              : value,
          );
        };
        let checked = 0;
        const workers = async (items: Replay[], summary: boolean) => {
          let next = 0,
            loaded = 0;
          await Promise.all(
            Array.from({ length: Math.min(3, items.length) }, async () => {
              while (next < items.length && !signal.aborted) {
                const item = items[next++];
                await read(item, summary);
                if (!signal.aborted)
                  update(summary ? 'stats' : 'details', summary ? ++checked : ++loaded, item);
              }
            }),
          );
        };
        if (filtered) {
          const found = await availableReplays(
            query.limit,
            (page, limit) => loadPage(page, limit, signal),
            (item) => loadPerformance(item, true, signal),
            signal,
            (items, values) => {
              const previous = result.items.length;
              if (items.length === previous) return;
              const fresh = items.slice(previous).map((i) => ({ ...i }));
              result.items.push(...fresh);
              for (const value of values.slice(previous)) stats.set(value.replayId, value);
              update('stats', items.length, undefined, fresh);
            },
            { window: query, matches, scanLimit },
          );
          result.performanceFilter = found.performanceFilter;
        } else {
          await recentReplays(
            query.limit,
            (page, size) => {
              signal.throwIfAborted();
              return loadPage(page, size, signal);
            },
            async (items, fresh) => {
              result.items = [...items];
              update('stats', checked, undefined, fresh);
              await workers(fresh, true);
            },
            query,
          );
        }
        // An empty search has no cards to enrich. Do not announce 0 / 0 details.
        if (!result.items.length) {
          if (showStats) result.battlePerformances = [];
          emit({ type: 'done', value: withCardFields(result, query.limit) });
          return;
        }
        update('details', 0);
        await workers(
          result.items.filter((i) => stats.get(i.id)?.status === 'available'),
          false,
        );
        for (const [id, value] of stats)
          if (value.status === 'available' && value.detailsPending)
            stats.set(id, { ...value, detailsPending: false });
        update('details', result.items.length);
        emit({ type: 'done', value: withCardFields(result, query.limit) });
      };
      void run()
        .catch(() => {
          if (closed) return;
          emit({ type: 'error', error: '部分战绩暂时无法读取，已显示的结果仍可查看。' });
          cancel();
          writer.close();
        })
        .finally(() => {
          cleanup();
          if (!closed) {
            closed = true;
            writer.close();
          }
        });
    },
    cancel() {
      cancel();
    },
  });
  return new Response(body, {
    headers: {
      'Content-Type': 'application/x-ndjson; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Accel-Buffering': 'no',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

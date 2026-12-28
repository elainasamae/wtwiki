import { replayMessage } from './client-error';
// Gateways may return an HTML error page rather than the API's JSON body.
import { ALL_AVAILABLE, type BattlePerformance, type Replay, type ReplayResult, type ReplayUpdate } from './core';
// Safari reports invalid Response.json() bodies as a DOMException SyntaxError.
export async function readReplayResponse<T>(response: Response): Promise<T> {
  const message = [408, 504].includes(response.status)
    ? '读取回放超时，请稍后重试。'
    : response.ok
      ? '查询服务返回了无效数据，请稍后重试。'
      : '回放查询服务暂时不可用，请稍后重试。';
  const contentType = response.headers.get('Content-Type') || '';
  if (!/^application\/json(?:\s*;|$)/i.test(contentType)) {
    await response.body?.cancel();
    throw Error(message);
  }
  let data: unknown;
  try {
    data = await response.json();
  } catch (error) {
    if (error instanceof Error && ['AbortError', 'TimeoutError'].includes(error.name)) throw error;
    throw Error(message);
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw Error(message);
  if (!response.ok) {
    const error = (data as { error?: unknown }).error;
    throw Error(replayMessage(error, message));
  }
  return data as T;
}

// A 1,000-battle final record includes both the sorties and the card images. Bound each
// record separately from the 32 MiB transfer limit, independent of how fetch groups lines.
const MAX_RECORD = 8 * 1024 * 1024;

const validCountries = (ids?: string[]) =>
  ids == null || (Array.isArray(ids) && ids.every(id => typeof id === 'string'));
const validVehicles = (items?: Replay['usedVehicles']) =>
  items == null || (Array.isArray(items) && items.every(v =>
    typeof v?.id === 'string' && typeof v.name === 'string'));

export function validScore(stats: BattlePerformance) {
  return typeof stats?.replayId === 'string' && validCountries(stats.playerCountries) &&
    validVehicles(stats.usedVehicles) &&
    (stats.status === 'unavailable' || (stats.status === 'available' &&
      validVehicles(stats.sortieVehicles) && (stats.pr == null || Number.isFinite(stats.pr.value))));
}

function validItem(item: Replay) {
  return typeof item?.id === 'string' && typeof item.mission === 'string' &&
    Number.isFinite(item.startTime) && Number.isFinite(new Date(item.startTime * 1000).getTime()) &&
    validCountries(item.playerCountries);
}

// Validate before publishing any progress. A broken patch must leave the previous cards usable.
function checkCards(value: ReplayResult, nickname?: string) {
  if (!Array.isArray(value?.items) || typeof value.nickname !== 'string' ||
      (nickname !== undefined && value.nickname !== nickname) ||
      typeof value.fetchedAt !== 'string' || !value.items.every(validItem))
    throw Error('查询服务未返回有效回放数据。');
  // The aggregate consumes every score, even if no card would display it.
  const ids = new Set(value.items.map(item => item.id));
  const belongs = (score: BattlePerformance) => validScore(score) && ids.has(score.replayId);
  if ((value.latestBattle != null && !belongs(value.latestBattle)) ||
      (value.battlePerformances != null && (!Array.isArray(value.battlePerformances) ||
        !value.battlePerformances.every(belongs))))
    throw Error('查询服务未返回有效回放数据。');
}

export async function readReplayStream(
  response: Response,
  onUpdate: (update: Extract<ReplayUpdate, { type: 'result' }>) => void,
  nickname?: string,
): Promise<ReplayResult> {
  if (
    !response.ok ||
    !/^application\/x-ndjson(?:\s*;|$)/i.test(response.headers.get('Content-Type') || '')
  ) {
    const value = await readReplayResponse<ReplayResult>(response);
    // The player page also supports legacy JSON summaries without card fields.
    if (nickname !== undefined) checkCards(value, nickname);
    return value;
  }
  const reader = response.body?.getReader();
  if (!reader) throw Error('查询服务未返回有效回放数据。');
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let buffer = '',
    bytes = 0,
    result: ReplayResult | undefined,
    done = false;
  // Downloads finish out of order. Rebuild the index only when the set of cards
  // changes. Empty slots stay private, and published arrays are never mutated.
  let positions = new Map<string, number>();
  let scores: BattlePerformance[] = [];
  function indexCards(value: ReplayResult) {
    positions = new Map(value.items.map((item, i) => [item.id, i]));
    if (positions.size !== value.items.length) throw Error('查询服务未返回有效回放数据。');
    scores = [];
    for (const score of value.battlePerformances ?? []) scores[positions.get(score.replayId)!] = score;
  }
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      bytes += chunk.value.length;
      if (bytes > 33554432) throw Error('回放查询数据过长，请减少查询场数。');
      buffer += decoder.decode(chunk.value, { stream: true });
      let end: number;
      while ((end = buffer.indexOf('\n')) !== -1) {
        if (end > MAX_RECORD) throw Error('查询服务返回了无效数据。');
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 1);
        if (!line.trim()) continue;
        const update = JSON.parse(line) as ReplayUpdate;
        if (update.type === 'ping') continue;
        if (update.type === 'error') throw Error(replayMessage(update.error, '回放查询服务暂时不可用，请稍后重试。'));
        if (update.type === 'batch') {
          const page = update.value;
          checkCards(page, nickname);
          if (!result || page.nickname !== result.nickname || page.fetchedAt !== result.fetchedAt ||
              result.items.length + page.items.length > ALL_AVAILABLE)
            throw Error('查询服务未返回有效回放数据。');
          const items = [...result.items, ...page.items].sort((a, b) => b.startTime - a.startTime);
          result = { ...result, items };
          if (page.battlePerformances?.length)
            result.battlePerformances = [...(result.battlePerformances ?? []), ...page.battlePerformances];
          indexCards(result);
          if (scores.length) result.battlePerformances = scores.filter(Boolean);
          onUpdate({ ...update, type: 'result', value: result });
          continue;
        }
        if (update.type === 'patch') {
          const index = positions.get(update.item?.id);
          if (
            !result ||
            !validItem(update.item) ||
            index === undefined ||
            (update.performance && (!validScore(update.performance) ||
              update.performance.replayId !== update.item.id))
          )
            throw Error('查询服务未返回有效回放数据。');
          result = { ...result, items: result.items.slice() };
          result.items[index] = update.item;
          if (update.performance) {
            scores[index] = update.performance;
            result.battlePerformances = scores.filter(Boolean);
          }
          onUpdate({
            type: 'result',
            value: result,
            phase: update.phase,
            loaded: update.loaded,
            total: update.total,
          });
          continue;
        }
        if (update.type !== 'result' && update.type !== 'done')
          throw Error('查询服务未返回有效回放数据。');
        checkCards(update.value, nickname);
        result = update.value;
        if (update.type === 'result') {
          indexCards(result);
          onUpdate(update);
        } else done = true;
      }
      if (buffer.length > MAX_RECORD) throw Error('查询服务返回了无效数据。');
    }
    decoder.decode();
    if (!done || !result || buffer.trim())
      throw Error('查询连接中断，已显示的战绩仍可查看，请重新查询。');
    return result;
  } finally {
    await reader.cancel();
  }
}

import { useEffect, useState } from 'react';
import { formatLocalDateTime } from '../shared/local-time';

type Row = { id: string; name: string; reason?: string; at: string };
type Status = {
  checkedAt: string; game?: string; aircraft?: number; ground?: number; pending?: number; problem?: string | null;
  failed?: Row[]; workshop?: Row[]; recent?: { at: string; fresh: string[]; renewed: string[] }[];
};
/** What wt-exterior-sync on the server did last: new and renewed models of /models/ and /paint/. */
export default function ExteriorSyncPanel() {
  const [status, setStatus] = useState<Status | null>(null), [error, setError] = useState(false);
  useEffect(() => {
    let alive = true;
    fetch('/stats/exterior-sync.json', { cache: 'no-store', signal: AbortSignal.timeout(20000) })
      .then(async response => { if (!response.ok) throw Error(); return response.json() as Promise<Status>; })
      .then(next => { if (alive) setStatus(next); }).catch(() => { if (alive) setError(true); });
    return () => { alive = false; };
  }, []);
  const failed = status?.failed ?? [], workshop = status?.workshop ?? [];
  const summary = !status ? '' : status.problem
    ?? (Date.now() - Date.parse(status.checkedAt) > 3 * 3600e3 ? '超过 3 小时没有检查，请查看服务器' : failed.length ? `${failed.length} 辆载具没有同步成功` : '同步正常');
  return (
    <section className="uid-admin-panel replay-session-panel" aria-labelledby="exterior-sync-title">
      <h2 id="exterior-sync-title">载具模型同步</h2>
      {error && <p className="uid-form-error" role="alert">暂时无法读取同步状态，请刷新后重试。</p>}
      {status && <div className="replay-session-status" role="status">
        <strong>{summary}</strong>
        <span>最近检查：{formatLocalDateTime(status.checkedAt, '')}</span>
        <span>游戏版本：{status.game ?? '—'}</span>
        <span>已有模型：空中 {status.aircraft ?? '—'} · 地面 {status.ground ?? '—'}</span>
        {!!status.pending && <span>等待更新外观：{status.pending} 辆</span>}
        {failed.map(row => <span key={row.id}>{row.name}：{row.reason}（{formatLocalDateTime(row.at, '')}）</span>)}
        {workshop.map(row => <span key={row.id}>{row.name}：涂装工坊暂时无法加入</span>)}
        {(status.recent ?? []).slice(0, 5).map(entry => <span key={entry.at}>{formatLocalDateTime(entry.at, '')}
          {entry.fresh.length > 0 && ` 新增 ${entry.fresh.join('、')}`}{entry.renewed.length > 0 && ` 更新 ${entry.renewed.join('、')}`}</span>)}
      </div>}
    </section>
  );
}

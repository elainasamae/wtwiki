import { serviceMessage } from '../shared/service-message';
import { uiText } from '../shared/site-language';
import { useEffect, useState } from 'react';
import { formatLocalDateTime } from '../shared/local-time';

// The Gaijin Market token the server uses to sample War Thunder prices for /market/ (admin only).
type Status = {
  configured: boolean;
  updatedAt: string | null;
  source: 'server' | 'admin' | 'helper' | null;
  serverEnabled?: boolean;
  backupConfigured?: boolean;
  expiresAt: number | null;
  state: string;
  lastRun: number | null;
  nextRun: number | null;
  lastError: string | null;
  items: number;
};
const states: Record<string, string> = {
  ok: '正在正常抓取',
  idle: '等待抓取',
  running: '正在抓取',
  error: '抓取出错',
  expired: 'Token 已失效，需要重新登录市场',
  no_token: '尚未设置 Token',
};
const snippet = 'JSON.parse(localStorage.getItem("MarketApp,auth,tokenPair")).token';
const seconds = (ts: number | null) => (ts ? new Date(ts * 1000).toISOString() : null);

async function market(body?: unknown) {
  const response = await fetch('/api/market/admin', {
    method: body === undefined ? 'GET' : 'POST',
    credentials: 'same-origin',
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(20000),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(serviceMessage(result?.error, '市场服务暂时不可用。'));
  return result as Status;
}

export default function MarketTokenPanel() {
  const [status, setStatus] = useState<Status | null>(null);
  const [token, setToken] = useState(''),
    [busy, setBusy] = useState(true),
    [error, setError] = useState(''),
    [message, setMessage] = useState('');
  useEffect(() => {
    let alive = true;
    void market()
      .then((s) => alive && setStatus(s))
      .catch(() => alive && setError('暂时无法读取市场 Token 状态，请刷新后重试。'))
      .finally(() => alive && setBusy(false));
    return () => {
      alive = false;
    };
  }, []);
  async function act(body: unknown, done: string) {
    if (busy) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      setStatus(await market(body));
      setToken('');
      setMessage(done);
    } catch (error) {
      setError(error instanceof TypeError || error instanceof SyntaxError || (error as Error).name === 'TimeoutError'
        ? '暂时无法确认操作结果，请刷新后重试。' : (error as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section id="market-token" className="uid-admin-panel replay-session-panel" aria-labelledby="market-token-title">
      <h2 id="market-token-title">{uiText("市场行情 Token")}</h2>
      <p>{uiText("服务器每 15 分钟只读查询一次市场行情。网页和接口不会显示授权内容。")}</p>
      <p>{uiText(status?.serverEnabled
        ? "已启用服务器自动续期，无需保持浏览器运行。下方保存或删除操作只影响备用 Token。"
        : "可以使用同步助手或手动保存市场授权。")}</p>
      {status && (
        <div className="replay-session-status" role="status">
          <strong>{uiText(states[status.state] || '市场暂时不可用')}</strong>
          <span>{uiText("Token 过期：")}{uiText(formatLocalDateTime(seconds(status.expiresAt), status.configured ? '未知' : '尚未设置'))}</span>
          <span>{uiText("当前授权更新于 ")}{uiText(formatLocalDateTime(status.updatedAt, '尚未保存'))}
            {uiText(status.updatedAt ? (status.source === 'server' ? ' · 服务器自动续期' : status.source === 'helper' ? ' · 由同步助手自动更新' : ' · 手动粘贴') : '')}
          </span>
          <span>{uiText("最近抓取：")}{uiText(formatLocalDateTime(seconds(status.lastRun), '尚未抓取'))}
            {uiText(status.lastRun ? ` · ${status.items} 件商品` : '')}
          </span>
          {uiText(status.lastError && <span>{uiText("最近错误：")}{uiText(serviceMessage(status.lastError, '市场服务暂时不可用。'))}</span>)}
        </div>
      )}
      <div className="account-actions">
        <a className="uid-apply-jump" href="https://trade.gaijin.net/market/sell" target="_blank" rel="noopener noreferrer">{uiText("打开 Gaijin 市场")}</a>
        <a className="uid-apply-jump" href="/market/">{uiText("查看行情页")}</a>
        <button className="uid-apply-jump" disabled={busy || !(status?.configured || status?.serverEnabled)} onClick={() => void act({ action: 'collect' }, '已开始抓取，稍后刷新查看结果。')}>{uiText("立即抓取")}</button>
        <button className="uid-apply-jump" disabled={busy || !(status?.backupConfigured ?? status?.configured)} onClick={() => void act({ action: 'clear' }, '已删除保存的市场 Token。')}>{uiText(status?.serverEnabled ? "删除备用 Token" : "删除 Token")}</button>
      </div>
      <form
        className="account-form"
        onSubmit={(e) => {
          e.preventDefault();
          void act({ token }, status?.serverEnabled ? '备用 Token 已保存。' : 'Token 已保存，正在开始抓取。');
        }}
      >
        <label htmlFor="market-token-input">{uiText("新的市场 Token")}<textarea
            id="market-token-input"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            rows={3}
            maxLength={16000}
            required
            autoComplete="off"
            spellCheck={false}
            disabled={busy}
          />
        </label>
        <small>{uiText("在浏览器登录 trade.gaijin.net 市场，按 F12 打开控制台，执行 ")}<code>{uiText(snippet)}</code>{uiText("，把输出的内容（eyJ… 开头）粘贴在此处。不要发到聊天中。")}</small>
        <button className="uid-primary" disabled={busy || !token.trim()}>
          {uiText(busy ? '正在保存…' : status?.serverEnabled ? '保存备用 Token' : '保存 Token 并开始抓取')}
        </button>
      </form>
      {uiText(error && (
        <p className="uid-form-error" role="alert">
          {uiText(error)}
        </p>
      ))}
      {uiText(message && (
        <p className="uid-admin-success" role="status">
          {uiText(message)}
        </p>
      ))}
    </section>
  );
}

import { localizedSiteHref, uiText } from '../shared/site-language';
import { useEffect, useState } from 'react';
import { Link2, Unlink } from 'lucide-react';
import { bindNickname, readBinding, unbindNickname, type GameBinding } from '../shared/game-binding';
import { formatLocalDate } from '../shared/local-time';

/** One game nickname per account: replay and player pages start with it, and its battles are kept for good. */
export default function GameBindingPanel({ canQueryPlayers }: { canQueryPlayers: boolean }) {
  const [binding, setBinding] = useState<GameBinding | null>();
  const [attempt, setAttempt] = useState(0);
  const [draft, setDraft] = useState('');
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  useEffect(() => {
    let current = true;
    void readBinding().then((value) => {
      if (!current) return;
      setBinding(value);
      setEditing(!value?.nickname);
    });
    return () => { current = false; };
  }, [attempt]);
  async function run(action: () => Promise<GameBinding>, done: string) {
    if (busy) return;
    setBusy(true);
    setMessage('');
    try {
      const value = await action();
      setBinding(value);
      setEditing(!value.nickname);
      setDraft('');
      setMessage(done);
    } catch (error) {
      setMessage((error as Error).message);
    } finally {
      setBusy(false);
    }
  }
  if (binding === undefined) return null;
  return (
    <section className="uid-admin-panel account-binding" aria-labelledby="binding-title">
      <h2 id="binding-title">{uiText("绑定游戏昵称")}</h2>
      <p className="account-binding-help">{uiText("每个账户可绑定一个游戏昵称。绑定后，战斗回放和玩家数据页会默认查询这个昵称，本站也会一直自动保存它的对局，不会因长期未查询而中断。")}</p>
      {!binding ? (
        <div className="account-actions" aria-live="polite">
          <span>{uiText("数据读取失败")}</span>
          <button type="button" className="uid-secondary" onClick={() => {
            setBinding(undefined);
            setAttempt(n => n + 1);
          }}>{uiText("重试")}</button>
        </div>
      ) : binding.nickname && !editing ? (
        <div className="account-binding-current">
          <div>
            <b>{binding.nickname}</b>
            {uiText(binding.boundAt && <small>{uiText("绑定于 ")}{uiText(formatLocalDate(binding.boundAt))}</small>)}
          </div>
          <div className="account-actions">
            {canQueryPlayers && (
              <a className="uid-secondary" href={localizedSiteHref(`/player/?nickname=${encodeURIComponent(binding.nickname)}`)}>{uiText("查看数据")}</a>
            )}
            <button type="button" className="uid-secondary" disabled={busy} onClick={() => setEditing(true)}>
              <Link2 size={16} />{uiText(" 换绑")}</button>
            <button type="button" className="uid-secondary" disabled={busy} onClick={() => void run(unbindNickname, '已解除绑定。')}>
              <Unlink size={16} />{uiText(" 解绑")}</button>
          </div>
        </div>
      ) : (
        <form
          className="account-form account-binding-form"
          onSubmit={(e) => {
            e.preventDefault();
            void run(() => bindNickname(draft), '已绑定。');
          }}
        >
          <label>{uiText("游戏昵称")}<input required readOnly={busy} maxLength={64} autoComplete="off" spellCheck={false} value={draft} placeholder={uiText("完整昵称，含 @live / @psn 后缀")} onChange={(e) => setDraft(e.target.value)} />
          </label>
          <div className="account-actions">
            <button className="uid-primary" type="submit" disabled={busy || !draft.trim()}>
              {uiText(binding.nickname ? '换绑' : '绑定')}
            </button>
            {uiText(binding.nickname && (
              <button type="button" className="uid-secondary" disabled={busy} onClick={() => setEditing(false)}>{uiText("取消")}</button>
            ))}
          </div>
        </form>
      )}
      {uiText(message && <p className="account-binding-message" role="status">{uiText(message)}</p>)}
    </section>
  );
}

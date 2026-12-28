import { useEffect, useId, useRef, useState } from 'react';
import { uiText } from '../shared/site-language';
import { playerRequest } from './access';

const MIN_PREFIX = 2;
const MOST = 10;
const PAUSE = 60_000;

/** The nickname input with suggestions: names used in this browser, then players whose name starts like the text. */
export function NicknameField({ value, known, bound, onChange, onChoose }: {
  value: string;
  /** Names this browser knows, newest first. */
  known: string[];
  bound: string | null;
  onChange: (value: string) => void;
  onChoose: (nickname: string) => void;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  // A list opened by a click shows the names of this browser, whatever stands in the field.
  const [typed, setTyped] = useState(false);
  const [active, setActive] = useState(-1);
  const [found, setFound] = useState<{ prefix: string; names: string[] }>({ prefix: '', names: [] });
  // After a refusal the page types on without suggestions for a while.
  const quietUntil = useRef(0);
  const prefix = value.trim(), folded = prefix.toLowerCase();

  useEffect(() => {
    if (!open || !typed || prefix.length < MIN_PREFIX || found.prefix === folded) return;
    // A short list held every name with that beginning: the longer text asks for a part of it.
    if (found.prefix && folded.startsWith(found.prefix) && found.names.length < MOST) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      if (Date.now() < quietUntil.current) return;
      void playerRequest(`/api/player-search?${new URLSearchParams({ prefix })}`, AbortSignal.any([controller.signal, AbortSignal.timeout(20000)]))
        .then(async (response) => {
          const data = await response.json().catch(() => null);
          if (!response.ok || !Array.isArray(data?.names)) {
            quietUntil.current = Date.now() + PAUSE;
            return;
          }
          const names = data.names.filter((name: unknown) => typeof name === 'string' && name);
          if (!controller.signal.aborted) setFound({ prefix: folded, names });
        })
        .catch(() => undefined);
    }, 250);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [open, typed, prefix, folded, found]);

  // Names found for a shorter text still fit while the next answer is on its way.
  const fits = (name: string) => name !== prefix && (!typed || name.toLowerCase().startsWith(folded));
  const names = [...new Set([...known, ...(typed && found.prefix && folded.startsWith(found.prefix) ? found.names : [])].filter(fits))].slice(0, MOST);
  const shown = open && names.length > 0;
  // A new text or a list opened again starts without a choice.
  useEffect(() => setActive(-1), [value, shown]);
  const close = () => {
    setOpen(false);
    setTyped(false);
  };
  const choose = (name: string) => {
    onChange(name);
    close();
    onChoose(name);
  };

  return (
    <div className="replay-name player-name">
      <label>{uiText('玩家昵称')}
        <input required maxLength={64} autoComplete="off" autoCapitalize="none" spellCheck={false} aria-label={uiText('玩家昵称')}
          role="combobox" aria-autocomplete="list" aria-expanded={shown} aria-controls={shown ? `${id}-list` : undefined}
          aria-activedescendant={shown && active >= 0 && names[active] ? `${id}-${active}` : undefined}
          value={value} placeholder={uiText('完整昵称，含 @live / @psn 后缀')}
          onChange={(event) => { onChange(event.target.value); setTyped(true); setOpen(true); }}
          onClick={() => setOpen(true)}
          onBlur={close}
          onKeyDown={(event) => {
            // Enter and arrow keys may belong to the IME candidate window.
            if (event.nativeEvent.isComposing || event.keyCode === 229) return;
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault();
              if (!shown) setOpen(true);
              else setActive((index) => (event.key === 'ArrowDown' ? Math.min(index + 1, names.length - 1) : Math.max(index - 1, -1)));
            } else if (event.key === 'Enter') {
              if (shown && names[active]) {
                event.preventDefault();
                choose(names[active]);
              } else close();
            } else if (event.key === 'Escape' && shown) {
              event.preventDefault();
              setOpen(false);
            }
          }} />
      </label>
      {shown && (
        <ul id={`${id}-list`} role="listbox" aria-label={uiText('昵称建议')} className="player-suggestions" onMouseDown={(event) => event.preventDefault()}>
          {/* A list that opens under the resting pointer must not take the choice from the keyboard: hovering only colours. */}
          {names.map((name, index) => (
            <li key={name} id={`${id}-${index}`} role="option" aria-selected={index === active} onClick={() => choose(name)}>{name}</li>
          ))}
        </ul>
      )}
      {bound && bound !== value && (
        <button type="button" className="replay-bound-name" onClick={() => onChange(bound)}>{uiText('使用绑定昵称 ')}{bound}</button>
      )}
    </div>
  );
}

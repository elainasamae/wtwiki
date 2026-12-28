import { useEffect, useRef, useState } from 'react';

/** Unsent public forms only. The key is independent of the language in the URL. */
export function createTabDraft<K extends string>(key: string, limits: Record<K, number>, keepOverflow = false) {
  type Fields = Record<K, string>;
  const fields = Object.keys(limits) as K[];
  function sanitize(value: unknown): Fields {
    const result = {} as Fields;
    for (const field of fields) {
      const text = value && typeof value === 'object' ? (value as Fields)[field] : undefined;
      result[field] = typeof text !== 'string' ? '' : keepOverflow ? text : text.slice(0, limits[field]);
    }
    return result;
  }
  const empty = sanitize(null);
  function read() {
    try {
      return sanitize(JSON.parse(sessionStorage.getItem(key) ?? 'null'));
    } catch {
      return undefined;
    }
  }
  return function useTabDraft() {
    const [draft, setDraft] = useState(() => read() ?? empty);
    const [unsaved, setUnsaved] = useState(() => fields.some(field => draft[field].length > limits[field]));
    const pending = useRef<Fields | null>(null);
    const timer = useRef<number | undefined>(undefined);
    const failed = useRef(unsaved);

    function flush() {
      window.clearTimeout(timer.current);
      const next = pending.current;
      if (!next) return;
      pending.current = null;
      // Never restore a prefix that looks like the complete message.
      const oversized = fields.some(field => next[field].length > limits[field]);
      try {
        if (oversized || !fields.some(field => next[field])) sessionStorage.removeItem(key);
        else sessionStorage.setItem(key, JSON.stringify(next));
        failed.current = oversized;
      } catch {
        // A previous version would be misleading after a quota failure.
        try { sessionStorage.removeItem(key); } catch { /* storage blocked */ }
        failed.current = true;
      }
      setUnsaved(failed.current);
    }

    useEffect(() => {
      function hide() {
        if (document.hidden) flush();
      }
      function resume(event: PageTransitionEvent) {
        // A cached page can predate submission, but may also hold the only unsaved copy.
        if (!event.persisted || failed.current || pending.current) return;
        const latest = read();
        if (latest) setDraft(latest);
      }
      document.addEventListener('visibilitychange', hide);
      window.addEventListener('pagehide', flush);
      window.addEventListener('pageshow', resume);
      return () => {
        document.removeEventListener('visibilitychange', hide);
        window.removeEventListener('pagehide', flush);
        window.removeEventListener('pageshow', resume);
        flush();
      };
    }, []);
    function update(value: Fields) {
      const next = sanitize(value);
      setDraft(next);
      pending.current = next;
      window.clearTimeout(timer.current);
      // Clear synchronously on submission. A pending timer must never resurrect it.
      if (!fields.some(field => next[field]) || fields.some(field => next[field].length > limits[field])) flush();
      else timer.current = window.setTimeout(flush, 250);
    }
    return [draft, update, unsaved] as const;
  };
}

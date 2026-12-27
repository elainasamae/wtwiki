import { useEffect, useState } from 'react';

/** Unsent public forms only. The key is independent of the language in the URL. */
export function createTabDraft<K extends string>(key: string, limits: Record<K, number>) {
  type Fields = Record<K, string>;
  const fields = Object.keys(limits) as K[];
  function sanitize(value: unknown): Fields {
    const result = {} as Fields;
    for (const field of fields) {
      const text = value && typeof value === 'object' ? (value as Fields)[field] : undefined;
      result[field] = typeof text === 'string' ? text.slice(0, limits[field]) : '';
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
    useEffect(() => {
      // An older copy in the back/forward cache can predate a successful submission.
      function resume(event: PageTransitionEvent) {
        if (!event.persisted) return;
        const latest = read();
        if (latest) setDraft(latest);
      }
      window.addEventListener('pageshow', resume);
      return () => window.removeEventListener('pageshow', resume);
    }, []);
    function update(value: Fields) {
      const next = sanitize(value);
      setDraft(next);
      // Save on the input event, even if the very next click navigates away.
      try {
        if (fields.some(field => next[field])) sessionStorage.setItem(key, JSON.stringify(next));
        else sessionStorage.removeItem(key);
      } catch {
        // A blocked or full store must not prevent editing or sending.
      }
    }
    return [draft, update] as const;
  };
}

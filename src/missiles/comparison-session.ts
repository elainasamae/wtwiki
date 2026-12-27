import type { MissileMode } from './catalog';
import type { Conditions } from './physics';
import { MISSILE_LIMIT } from './comparison';

interface Comparison {
  selected: string[];
  conditions: Conditions;
  applied: Conditions;
}

const key = (mode: MissileMode) => 'wt-missiles-2d-v1:' + mode;

// Keep the inputs separate from the last successful calculation. In particular,
// a blank editing field must never turn into zero and change the graph.
export function readComparison(
  mode: MissileMode,
  catalog: { selected: string[]; defaults: Conditions },
  fields: readonly (readonly [keyof Conditions, string, number, number, ...unknown[]])[],
): Comparison {
  const fallback = { selected: catalog.selected, conditions: catalog.defaults, applied: catalog.defaults };
  try {
    const value = JSON.parse(sessionStorage.getItem(key(mode)) || 'null');
    if (!value || !Array.isArray(value.selected) || value.selected.length > MISSILE_LIMIT ||
        !value.selected.every((id: unknown) => typeof id === 'string' && id.length > 0 && id.length <= 200) ||
        new Set(value.selected).size !== value.selected.length) return fallback;
    const applied = { ...catalog.defaults }, conditions = { ...catalog.defaults };
    for (const [name, , min, max] of fields) {
      const last = value.applied?.[name], draft = value.conditions?.[name];
      if (!Number.isFinite(last) || last < min || last > max) return fallback;
      applied[name] = last;
      conditions[name] = draft === null ? NaN : Number.isFinite(draft) ? draft : last;
    }
    return { selected: value.selected, applied, conditions };
  } catch {
    return fallback;
  }
}

export function saveComparison(mode: MissileMode, comparison: Comparison) {
  try {
    sessionStorage.setItem(key(mode), JSON.stringify(comparison));
  } catch {
    // Private browsing may disallow storage. Keep the current comparison usable.
  }
}

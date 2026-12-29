import { useEffect, useRef, useState } from 'react';
import { canResearch } from './planner';
import type { TreeData, Vehicle } from './types';

const KEY = 'wt-tree-owned';
const NONE: ReadonlySet<string> = new Set();
type Owned = ReadonlyMap<string, ReadonlySet<string>>;

function readOwned(): Owned {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, unknown>;
    return new Map(
      Object.entries(saved).map(([tree, ids]) => [
        tree,
        new Set(Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string') : []),
      ]),
    );
  } catch {
    return new Map();
  }
}

/** Writes one tree's vehicles; the others stay as they are stored, since another tab may have changed them. */
function saveOwned(tree: string, ids: ReadonlySet<string>) {
  try {
    const all = new Map(readOwned());
    if (ids.size) all.set(tree, ids);
    else all.delete(tree);
    localStorage.setItem(KEY, JSON.stringify(Object.fromEntries([...all].map(([key, value]) => [key, [...value]]))));
  } catch {
    /* Blocked or full storage: the marks last as long as the page. */
  }
}

/**
 * The vehicle with everything on its line that has to be bought before it. Of a folder before it only the first
 * vehicle is certain (the others follow that one), unless one of the folder is owned already.
 */
export function withPrerequisites(
  tree: Pick<TreeData, 'vehicles'>,
  vehicle: Vehicle,
  owned: ReadonlySet<string> = NONE,
): string[] {
  const byId = new Map(tree.vehicles.map((item) => [item.unit_id, item]));
  const before = (id: string): Vehicle | undefined => {
    const folder = tree.vehicles.filter((item) => item.group_id === id && canResearch(item));
    return (
      byId.get(id) ??
      (folder.some((item) => owned.has(item.unit_id))
        ? undefined
        : folder.sort((a, b) => (a.group_position ?? 0) - (b.group_position ?? 0))[0])
    );
  };
  const line: string[] = [];
  let item: Vehicle | undefined = vehicle;
  while (item && !line.includes(item.unit_id)) {
    line.push(item.unit_id);
    item = item.requirement_id ? before(item.requirement_id) : undefined;
  }
  return line;
}

/** The vehicles the user has marked as owned in the shown tree (nation and branch), kept in this browser. */
export function useOwned(key: string) {
  const [all, setAll] = useState(readOwned);
  const saved = useRef(all);
  useEffect(() => {
    const before = saved.current;
    saved.current = all;
    for (const [tree, ids] of all) if (before.get(tree) !== ids) saveOwned(tree, ids);
  }, [all]);
  useEffect(() => {
    const changedElsewhere = (event: StorageEvent) => {
      if (event.key !== KEY) return;
      saved.current = readOwned();
      setAll(saved.current);
    };
    window.addEventListener('storage', changedElsewhere);
    return () => window.removeEventListener('storage', changedElsewhere);
  }, []);
  const change = (update: (ids: Set<string>) => void) =>
    setAll((previous) => {
      const ids = new Set(previous.get(key));
      update(ids);
      return new Map(previous).set(key, ids);
    });
  return [all.get(key) ?? NONE, change] as const;
}

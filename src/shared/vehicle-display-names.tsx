import { uiText } from './site-language';
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { loadNames } from '../tree/data';
import type { NameIndex } from '../tree/types';
import { chineseVehicleNames } from './site-language';
import { searchKey } from './search-key';

/** For a tooltip of the browser, which has no font for the game's marks: "◍T-80U-E1" → "T-80U-E1". */
export const withoutMark = (name: string) => name.replace(/^[\u22c4-\u22f1\u2409-\u2422\u2509-\u25ee\u2622\uf059]+/u, '');

export function vehicleDisplayNames(index: NameIndex | null, chinese: boolean) {
  function lookup(table: Record<string, string> | undefined, id: string) {
    return table && Object.hasOwn(table, id) ? table[id] : '';
  }
  let replayIds: Map<string, string | null> | undefined;
  let unitsByName: Map<string, string[]> | undefined;
  return {
    index,
    label(id: string | undefined, fallback: string) {
      const key = id?.toLowerCase() ?? '';
      return (chinese && lookup(index?.vehicles, key)) || lookup(index?.english, key) || fallback;
    },
    searchNames(id: string, fallback: string) {
      const key = id.toLowerCase();
      return [fallback, lookup(index?.vehicles, key), lookup(index?.english, key), id].join(' ');
    },
    /** The units with this English name, however it is spaced and dotted; several nations can share one. */
    unitsNamed(english: string): string[] {
      if (!unitsByName) {
        unitsByName = new Map();
        for (const [id, name] of Object.entries(index?.english ?? {})) {
          const key = searchKey(withoutMark(name));
          if (key) unitsByName.set(key, [...(unitsByName.get(key) ?? []), id]);
        }
      }
      return unitsByName.get(searchKey(english)) ?? [];
    },
    /** The vehicle's names one by one, for a search that must not run the end of one name into the next. */
    nameList(id: string) {
      const key = id.toLowerCase();
      return [lookup(index?.vehicles, key), lookup(index?.english, key)].filter(Boolean);
    },
    // A datalist selection can contain an insignia absent from an old scoreboard.
    // Send the unit ID for an exact, unambiguous name; leave partial searches to the API.
    replayFilter(text: string) {
      if (!index || !text) return text;
      if (!replayIds) {
        // Results stream in card by card. Build the exact-name index once per
        // catalogue, keeping ambiguous labels as text for the API to resolve.
        replayIds = new Map();
        for (const table of [index.vehicles, index.english ?? {}]) {
          for (const [id, name] of Object.entries(table)) {
            const previous = replayIds.get(name);
            replayIds.set(name, previous === undefined || previous === id ? id : null);
          }
        }
      }
      return replayIds.get(text) ?? text;
    },
  };
}

const VehicleNames = createContext(vehicleDisplayNames(null, true));
export const useVehicleNames = () => useContext(VehicleNames);

export function VehicleNamesProvider({ children }: { children: ReactNode }) {
  const [index, setIndex] = useState<NameIndex | null>(null);
  useEffect(() => {
    let mounted = true;
    const refresh = () => {
      void loadNames().then(data => { if (mounted) setIndex(data); }).catch(() => {});
    };
    refresh();
    window.addEventListener('pageshow', refresh);
    window.addEventListener('online', refresh);
    return () => {
      mounted = false;
      window.removeEventListener('pageshow', refresh);
      window.removeEventListener('online', refresh);
    };
  }, []);
  const names = useMemo(() => vehicleDisplayNames(index, chineseVehicleNames()), [index]);
  return <VehicleNames.Provider value={names}>{uiText(children)}</VehicleNames.Provider>;
}

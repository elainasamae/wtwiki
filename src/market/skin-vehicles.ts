// Which vehicle a camouflage of the market is for. The market names it in English ("Leopard 2A4M 'Barracuda'",
// "Conqueror 'Desert Rats'") and gives no id, so the vehicle is read from the name. Used for searching only.
import type { NameIndex } from '../tree/types';

/** Lower case words of a name: "Pz.Kpfw. IV Ausf. F2" → pz kpfw iv ausf f2. */
const words = (name: string) => name.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

export function skinVehicles(index: NameIndex | null): (name: string) => string[] {
  const whole = new Map<string, string[]>(), begun = new Map<string, string[]>();
  const add = (map: Map<string, string[]>, key: string, id: string) => {
    const list = map.get(key);
    if (!list) map.set(key, [id]);
    else if (!list.includes(id)) list.push(id);
  };
  let longest = 1;
  // Some camouflages have the vehicle's Chinese name (F-14A (伊朗): 试验涂装).
  for (const table of [index?.english, index?.vehicles])
    for (const [id, name] of Object.entries(table ?? {})) {
      const parts = words(name), key = parts.join(' ');
      if (key.length < 2) continue;
      add(whole, key, id);
      longest = Math.max(longest, parts.length);
      for (let n = 2; n < parts.length; n++) add(begun, parts.slice(0, n).join(' '), id);
    }
  return (name) => {
    // The camouflage's own name stands in quotes or after a colon; the vehicle comes first.
    const parts = words(name.replace(/:\s.*$/u, '').replace(/\s['"“‘«].*$/u, ''));
    for (let length = Math.min(longest, parts.length); length > 0; length--) {
      // "MiG-29" stands for all of them: the game has a MiG-29 (9-12) and others, but none of just that name.
      const key = parts.slice(0, length).join(' '), found = whole.get(key) ?? begun.get(key);
      if (found) return found;
    }
    return [];
  };
}

import { attachEditUV, type Atlas } from './atlas';
import type { Homes } from './whole';

// Only model data. A single replaceable entry in a separate database keeps storage bounded
// and cannot upgrade, lock or clear the user's projects.
type Prepared = {
  key: string;
  coverage: Uint8Array[];
  atlas: Atlas;
  coords: Float32Array[];
};

const dbName = 'wtwiki-paint-prepared';
const limit = 24 * 1024 * 1024;
export function preparationKey(file: string, size: number, bindings: Record<string, string>) {
  // Bump the revision when the surface routing or atlas algorithm changes.
  return JSON.stringify([1, file, size, bindings]);
}

function access(key: string, entry?: Prepared): Promise<Prepared | undefined> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(dbName, 1);
    open.onupgradeneeded = () => open.result.createObjectStore('last');
    open.onerror = open.onblocked = () => resolve(undefined);
    open.onsuccess = () => {
      const db = open.result;
      try {
        const tx = db.transaction('last', entry ? 'readwrite' : 'readonly');
        tx.onabort = () => resolve(undefined);
        const store = tx.objectStore('last');
        if (entry) {
          store.clear();
          store.put(entry, key);
          tx.oncomplete = () => resolve(undefined);
        } else {
          const read = store.get(key);
          read.onsuccess = () => resolve(read.result?.key === key ? read.result : undefined);
        }
      } catch (err) {
        reject(err);
      } finally {
        db.close();
      }
    };
  });
}

/** The read overlaps the model download. A blocked or disabled database never holds up editing. */
export function readPrepared(key: string) {
  return Promise.race([
    access(key).catch(() => undefined),
    new Promise<undefined>((resolve) => setTimeout(resolve, 900)),
  ]);
}

export function restoreCoverage(saved: Prepared | undefined, masks: Uint8Array[]) {
  const src = saved?.coverage;
  if (!Array.isArray(src) || src.length !== masks.length ||
    !masks.every((m, i) => src[i] instanceof Uint8Array && src[i].length === m.length)) return false;
  masks.forEach((m, i) => m.set(src[i]));
  return true;
}

export function restoreAtlas(saved: Prepared | undefined, homes: Homes, size: number) {
  if (!saved) return;
  const { coords, atlas } = saved;
  const meshes = [...homes.keys()];
  if (atlas?.size !== size || !(atlas.scale > 0 && atlas.scale <= 1) ||
      !Array.isArray(atlas.patches) || !atlas.patches.length ||
      !atlas.patches.every(p => p && [p.x,p.y,p.left,p.top].every(Number.isInteger) &&
        Array.isArray(p.runs) && p.runs.length % 3 === 0) ||
      !Array.isArray(coords) || coords.length !== meshes.length ||
      !meshes.every((m, i) => coords[i] instanceof Float32Array &&
        coords[i].length === 2 * m.geometry.attributes.uv1?.count)) return;
  meshes.forEach((mesh, i) => attachEditUV(mesh, coords[i]));
  return atlas;
}

export async function savePrepared(key: string, coverage: Uint8Array[], homes: Homes, atlas: Atlas) {
  try {
    const coords = [...homes.keys()].map(m => m.geometry.attributes.editUV.array as Float32Array);
    const bytes = [...coords, ...coverage].reduce((n, a) => n + a.byteLength, 0)
      + atlas.patches.reduce((n, p) => n + p.runs.length * 8 + 128, 0);
    if (bytes > limit) return;
    const estimate = await navigator.storage?.estimate?.();
    if (estimate?.quota && estimate.quota - (estimate.usage ?? 0) < bytes + limit) return;
    await access(key, { key, coverage, coords, atlas });
  } catch {
    // Quota, private mode and page shutdown must not affect project saving or export.
  }
}

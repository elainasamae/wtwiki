import * as T from 'three';
import { loadExteriorModel } from '../shot/exteriorModel';
import previewParts from './preview-parts.json';
import { arrivals } from './arrivals';

/** The short hash identifies the GLB revision whose material names were indexed. */
export function previewSlots(file: string): Record<string, string> {
  const hash = file.match(/-([0-9a-f]{12})\.glb$/)?.[1];
  const row = hash && ((previewParts as Record<string, string>)[hash] ?? arrivals.parts[hash]);
  return row ? Object.fromEntries(row.split(' ').map(s => s.split('='))) : {};
}

export type AircraftView = {
  id: string;
  camera: T.PerspectiveCamera;
  target: T.Vector3;
  fittings: Map<string, T.Object3D[]>;
};
type Choice = { parts: number[]; nodes: string[]; hiddenNodes?: string[] };
type Layout = { visuals: [string, number[]][]; mounts: { options: Choice[] }[] };

export function storeTexture(name: string) {
  return /^(?:[\w-]*drop_tank[\w-]*|pave_tack_pod_black|aero_3b)_c$/.test(name);
}

// A livery often contains a whole weapon collection. These are alternatives,
// not failed textures on the currently shown aircraft.
export function optionalStore(name: string) {
  return /(?:^|_)(?:\d+_?lb|gbu|jdam|aim|agm|bomb|missile|rocket|ffar|cartridge|mk_?\d|cbu|blu|sdb|fab|kab|r_?\d{2}|kh_?\d|zuni|hydra|sidewinder|bru_?\d|lau_?\d|aero_?\d|mer|pod|launcher|pylon)/i.test(name);
}

export function tankSlot(file: string, requested: Set<string>, choice: Choice, fittings: Set<string>) {
  const stem = file.match(/^([\w-]*drop_tank[\w-]*)-[0-9a-f]{12}\.glb$/)?.[1];
  if (!stem) return;
  const shared = stem + '_with_f_16_fuse_pylon_c';
  if (requested.has(shared) && fittings.has(shared) && choice.nodes.includes('pylon_ptb')) return shared;
  if (requested.has(stem + '_c')) return stem + '_c';
}

// The same model can contain a hatch, lenses and painted metal in one pod.
// Bind only the corresponding metal surface, not all children of the node.
function fitting(name: string, material: string) {
  if (!material.endsWith('_dynamic_masked_chrome_bump')) return;
  if (/^aero_3b_\d+$/.test(name)) return 'aero_3b_c';
  if (/^pave_tack_pod(?:_gun|_turret)?$/.test(name)) return 'pave_tack_pod_black_c';
}

export function mountPreview(copy: T.Object3D, aircraft: AircraftView, slots: Record<string, string>) {
  const group = new T.Group();
  const hidden = new Set<string>();
  const loaded: Awaited<ReturnType<typeof loadExteriorModel>>[] = [];
  const applied = new Set<string>();
  const failed = new Set<string>();
  const nodes = new Set<string>();
  const byNode = new Map<string, Set<string>>();
  const available = new Set<string>();
  for (const [name, templates] of aircraft.fittings) {
    const parts = new Set<string>();
    for (const template of templates) template.traverse(obj => {
      if (!(obj instanceof T.Mesh)) return;
      const slot = slots[obj.material.name] ?? fitting(name, obj.material.name);
      if (slot) {
        available.add(slot);
        parts.add(slot);
      }
    });
    byNode.set(name, parts);
  }
  copy.add(group);

  function show(visible: boolean) {
    group.visible = visible;
    copy.traverse(node => {
      if (hidden.has(node.userData.aircraftMount)) node.visible = !visible;
    });
  }

  function include(choice: Choice) {
    for (const name of choice.nodes) nodes.add(name);
    for (const name of choice.hiddenNodes ?? []) hidden.add(name);
  }

  async function attach(textures: string[]) {
    const requested = new Set(textures);
    if (!requested.size || !/^[\w.-]+$/.test(aircraft.id)) return applied;
    const prefix = '/shot/aircraft/loadouts/';
    // Paths and matrices come exclusively from the site's own loadout catalogue.
    const response = await fetch(prefix + encodeURIComponent(aircraft.id) + '.json', { signal: AbortSignal.timeout(12000) });
    if (response.status === 404) return applied;
    if (!response.ok) throw Error('Loadout catalogue unavailable');
    const layout: Layout = await response.json();
    const options = layout.mounts.flatMap(m => m.options);
    const rails = requested.has('aero_3b_c');
    const pod = requested.has('pave_tack_pod_black_c');
    const tanks = new Map<string, { slot: string; choices: Choice[] }>();
    const occupied = new Set<Choice>();
    for (const opt of options) {
      if (pod && opt.nodes.includes('pave_tack_pod') && !opt.parts.length) include(opt);
      if (opt.parts.length !== 1) continue;
      const file = layout.visuals[opt.parts[0]]?.[0];
      const slot = file && tankSlot(file, requested, opt, available);
      if (!slot) continue;
      if (!tanks.has(file)) tanks.set(file, { slot, choices: [] });
      tanks.get(file)!.choices.push(opt);
    }
    for (const [file, { slot, choices }] of tanks) {
      const owner = await loadExteriorModel(prefix + file, AbortSignal.timeout(18000)).catch(() => undefined);
      if (!owner) {
        failed.add(slot);
        continue;
      }
      loaded.push(owner);
      const sites = new Set<number>();
      for (const choice of choices) {
        const index = choice.parts[0];
        // On the F-111 leave the inboard pair free for the launch rails.
        if (sites.has(index) || (rails && choices.length >= 4 && choice.nodes.some(n => /^pylon_pivot[23]$/.test(n)))) continue;
        const mounted = owner.model.clone();
        mounted.matrixAutoUpdate = false;
        mounted.matrix.fromArray(layout.visuals[index][1]);
        mounted.matrixWorldNeedsUpdate = true;
        mounted.traverse(obj => {
          if (obj instanceof T.Mesh && obj.material.map && !obj.material.transparent) {
            obj.userData.previewPart = slot;
            applied.add(slot);
          }
        });
        include(choice);
        occupied.add(choice);
        sites.add(index);
        group.add(mounted);
      }
    }
    if (rails) {
      const taken = new Set(nodes);
      for (const opt of options) {
        if (opt.nodes.some(n => /^aero_3b_\d+$/.test(n)) && !opt.nodes.some(n => taken.has(n))) include(opt);
      }
    }
    // Match one compatible fitting arrangement per station. Only show the
    // aircraft's own meshes, never all the weapons listed by the skin.
    for (const mount of layout.mounts) {
      if (mount.options.some(o => occupied.has(o) || o.nodes.some(n => nodes.has(n)))) continue;
      let best: Choice | undefined, score = 0;
      for (const opt of mount.options) {
        if (opt.nodes.some(n => hidden.has(n)) || opt.hiddenNodes?.some(n => nodes.has(n))) continue;
        const matched = new Set<string>();
        for (const name of opt.nodes) for (const slot of byNode.get(name) ?? []) {
          if (requested.has(slot) && !storeTexture(slot)) matched.add(slot);
        }
        if (matched.size > score) {
          best = opt;
          score = matched.size;
        }
      }
      if (best) include(best);
    }
    const tray = new T.Group();
    let bay: T.Object3D | undefined;
    for (const name of nodes) {
      for (const template of aircraft.fittings.get(name) ?? []) {
        const node = template.clone(true);
        node.traverse(obj => {
          if (!(obj instanceof T.Mesh)) return;
          const slot = slots[obj.material.name] ?? fitting(name, obj.material.name);
          if (slot && requested.has(slot)) {
            obj.userData.previewPart = slot;
            applied.add(slot);
          }
        });
        if (name === 'bomb_bay1') bay = node;
        if (name.startsWith('pave_tack_pod')) tray.add(node);
        else group.add(node);
      }
    }
    if (bay && tray.children.length) {
      // The flattened F-111 model has the pod stowed, without an animation pivot.
      // Display the tray turned out around the longitudinal axis at the bay lip.
      const lip = new T.Box3().setFromObject(bay, true);
      if (!lip.isEmpty()) {
        tray.rotation.x = Math.PI;
        tray.position.set(0, 2 * lip.min.y, lip.min.z + lip.max.z);
      }
    }
    group.add(tray);
    show(true);
    return applied;
  }
  return { attach, show, failed, available, dispose() { for (const owner of loaded) owner.dispose(); } };
}

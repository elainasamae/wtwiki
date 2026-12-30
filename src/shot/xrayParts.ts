// The game's x-ray meshes of a vehicle's inner parts (/shot/xray/<vehicle>.glb, one node per *_dm part, built by
// tools/sync-xray-models.mjs). They replace the coarse collision meshes on screen; the simulation keeps the collision
// meshes, as the game does.
import * as THREE from 'three';
import { loadExteriorModel } from './exteriorModel';

export type PartCategory = 'spall' | 'fuel' | 'ammo' | 'crew' | 'engine' | 'transmission' | 'breech' | 'drive' | 'fcs' | 'part';
export const CATEGORY_COLORS: Record<PartCategory, number> = {
  spall: 0xa77bf0, fuel: 0xf07b2a, ammo: 0xe0a526, crew: 0x3f8cff, engine: 0x8a94a6, transmission: 0x6f7b8f,
  breech: 0x9aa3b5, drive: 0x56b4a6, fcs: 0x56b4a6, part: 0x9aa8b8,
};
const CATEGORIES: [RegExp, PartCategory][] = [
  [/^(?:spall_liner|nbc_liner)/, 'spall'], [/^fuel_tank/, 'fuel'], [/^ammo_/, 'ammo'],
  [/^(?:gunner|driver|loader|commander|crew)/, 'crew'], [/^engine/, 'engine'], [/^transmission/, 'transmission'],
  [/^cannon_breech/, 'breech'], [/^(?:drive_turret|turret_hydraulics|gun_trunnion)/, 'drive'],
  [/^(?:fire_control|radio|optic|power_system|auxiliary_power)/, 'fcs'],
];
/** What an inner part is; nothing for the armour inside the hull, which is not shown. */
export function partCategory(name: string): PartCategory | undefined {
  if (/^(?:composite_armor|firewall_armor)/.test(name)) return undefined;
  return CATEGORIES.find(([pattern]) => pattern.test(name))?.[1] ?? 'part';
}

export type XrayParts = ReadonlyMap<string, THREE.BufferGeometry>;
let index: Promise<Record<string, string>> | undefined;
const files = new Map<string, Promise<XrayParts>>();

async function read(file: string): Promise<XrayParts> {
  const { model } = await loadExteriorModel('/shot/xray/' + file, new AbortController().signal);
  const parts = new Map<string, THREE.BufferGeometry>(), point = new THREE.Vector3();
  model.updateMatrixWorld(true);
  model.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    const from: THREE.BufferAttribute = node.geometry.attributes.position, positions = new Float32Array(from.count * 3);
    for (let i = 0; i < from.count; i++) point.fromBufferAttribute(from, i).applyMatrix4(node.matrixWorld).toArray(positions, i * 3);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setIndex(node.geometry.index);
    geometry.computeVertexNormals();
    parts.set(node.name, geometry);
  });
  return parts;
}
/** The vehicle's inner parts by name, or nothing when it has no x-ray model or it does not load. */
export async function loadXrayParts(id: string): Promise<XrayParts | undefined> {
  index ??= fetch('/shot/xray/index.json').then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
  const file = (await index)[id];
  if (!file) return undefined;
  let parts = files.get(file);
  if (!parts) {
    parts = read(file);
    files.set(file, parts);
    parts.catch(() => files.delete(file));
  }
  return parts.catch(() => undefined);
}

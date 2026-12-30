// The round in flight: the game's own model of it (/shot/rounds, built by tools/sync-round-models.mjs), nose on the
// trajectory and pointing along it, or a plain shape of its family until that is there.
import * as THREE from 'three';
import { buildAmmoMesh, type AmmoVisualSpec } from './classicTracks';
import type { Track } from './effects';
import { loadExteriorModel } from './exteriorModel';

const ROOT = '/shot/rounds/';
/** Bullet → `file` or `file#scale` (generic shell models are 100 mm across; the game scales them by calibre). */
let index: Record<string, string> = {};
let requested = false;
const models = new Map<string, ReturnType<typeof loadExteriorModel>>();

/** Loads the list of round models once; rounds fired before it is there get their plain shape. */
export function loadRoundIndex() {
  if (requested) return;
  requested = true;
  fetch(ROOT + 'index.json').then((r) => (r.ok ? r.json() : {})).then((list) => { index = list; }).catch(() => undefined);
}

interface Body {
  /** The model's holder and where its nose sits, length and radius (m) of the rod. */
  holder: THREE.Group; base: number; length: number; radius: number;
  /** Cuts off what the armour has worn away; `cap` is the blunted front. */
  plane: THREE.Plane; cap: THREE.Mesh;
}

export function flightRound(spec: AmmoVisualSpec): THREE.Group {
  const entry = spec.bullet ? index[spec.bullet] : undefined;
  if (!entry) return buildAmmoMesh(spec);
  const [file, factor] = entry.split('#'), scale = Number(factor) || 1;
  const group = new THREE.Group();
  let request = models.get(file);
  if (!request) {
    request = loadExteriorModel(ROOT + file, new AbortController().signal);
    models.set(file, request);
    request.catch(() => models.delete(file));
  }
  request.then((asset) => {
    const model = asset.model.clone(true), meshes: THREE.Mesh[] = [];
    model.scale.setScalar(scale);
    model.traverse((node) => { if (node instanceof THREE.Mesh) meshes.push(node); });
    const plane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 1e4);
    let nose = -Infinity, tail = Infinity;
    for (const mesh of meshes) {
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
      nose = Math.max(nose, mesh.geometry.boundingBox!.max.x);
      tail = Math.min(tail, mesh.geometry.boundingBox!.min.x);
      mesh.userData.keepGeometry = true;
      mesh.userData.ownMaterial = true;
      mesh.renderOrder = 7;
      mesh.frustumCulled = false;
      const material: THREE.Material = (mesh.material as THREE.Material).clone();
      material.clippingPlanes = [plane];
      mesh.material = material;
    }
    if (!Number.isFinite(nose)) nose = 0;
    if (!Number.isFinite(tail)) tail = nose;
    // Radius of the front quarter: that of the rod, not of its fins.
    let radius = 0;
    for (const { geometry } of meshes) {
      const at = geometry.attributes.position;
      for (let i = 0; i < at.count; i++) if (at.getX(i) > nose - (nose - tail) * 0.25) radius = Math.max(radius, Math.hypot(at.getY(i), at.getZ(i)));
    }
    const holder = new THREE.Group();
    holder.rotation.z = Math.PI / 2;
    holder.position.y = -nose * scale;
    holder.add(model);
    const cap = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 8), new THREE.MeshStandardMaterial({ color: 0x6b6b6b, roughness: 0.45, metalness: 0.7 }));
    cap.visible = false;
    cap.renderOrder = 7;
    cap.frustumCulled = false;
    cap.userData.ownMaterial = true;
    group.add(holder, cap);
    group.userData.body = { holder, base: -nose * scale, length: (nose - tail) * scale, radius: Math.max(radius * scale, 0.002), plane, cap } satisfies Body;
  }).catch(() => group.add(buildAmmoMesh(spec)));
  return group;
}

const at = new THREE.Vector3(), along = new THREE.Vector3(), turn = new THREE.Quaternion();
/**
 * Wear of the penetrator (this site's approximation; the game deforms the rod in a shader of its own): along its track the
 * rod gets shorter from the nose by the share of penetration used up, and its front blunt.
 */
export function wearRound(round: THREE.Group, track?: Track, progress = 0) {
  const body: Body | undefined = round.userData.body;
  if (!body) return;
  let lost = 0;
  const wear = track?.er;
  if (track && wear?.length) {
    const gone = progress * Math.hypot(...[0, 1, 2].map((k) => track.to[k] - track.from[k]));
    let left = 1;
    if (gone >= wear[0][0]) {
      left = wear[wear.length - 1][1];
      for (let i = 1; i < wear.length; i++) {
        if (gone > wear[i][0]) continue;
        const [a, from] = wear[i - 1], [b, to] = wear[i];
        left = b > a ? from + ((to - from) * (gone - a)) / (b - a) : to;
        break;
      }
    }
    lost = Math.min(1 - Math.max(0, left), track.erCap ?? 0.45) * body.length;
  }
  body.holder.position.y = body.base + lost;
  const blunt = Math.min(1, lost / (body.radius * 6));
  body.cap.visible = lost > 0.002;
  body.cap.scale.set(body.radius * (1 + 0.7 * blunt), body.radius * (0.35 + 0.3 * blunt), body.radius * (1 + 0.7 * blunt));
  round.updateMatrixWorld(true);
  round.getWorldPosition(at);
  along.set(0, 1, 0).applyQuaternion(round.getWorldQuaternion(turn));
  body.plane.normal.copy(along).negate();
  body.plane.constant = along.dot(at) + (lost > 0 ? 0 : 1e4);
}

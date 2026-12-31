import { uiText } from '../shared/site-language';
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { Module, ModuleKind, TankModel, Vec3, Zone } from './model';
import type { ShotResult } from './sim';
import type { Penetrability, ShotAnalysis } from './engine';
import { buildTimeline, type Burst, type Timeline, type Track, type TrackKind } from './effects';
import projectileSheet from './projectile-sprites.webp';
import { flightRound, loadRoundIndex, wearRound } from './flightRound';
import { garageAppearance } from './garageAppearance';
import { ghostSurface, type SurfaceShader } from './ghostSurface';
import { CATEGORY_COLORS, loadXrayParts, partCategory, type PartCategory, type XrayParts } from './xrayParts';
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
/** Speed of the replay against its timeline. */
const PACE = 0.75;

export type CameraView = 'front' | 'side' | 'rear' | 'oblique' | 'top';
export interface ShotSceneHandle { view: (view: CameraView) => void; replay: () => void }
interface Props {
  vehicleId: string;
  model: TankModel;
  result: ShotResult | null;
  xray: boolean;
  onShoot: (origin: Vec3, direction: Vec3) => void;
  onHover: (zone: Zone | null) => void;
  /** The game's protection analysis of a line of fire (colours the sight and the vehicle); none on the schematic model. */
  analyze?: (origin: Vec3, direction: Vec3) => ShotAnalysis | null;
  /** Colour the vehicle by it, as the game's protection analysis does (hidden while a shot is shown). */
  overlay?: boolean;
  /** The round shown in flight: its family, calibre (mm), type and key of its game parameters. */
  ammo?: string;
  caliber?: number;
  shellType?: string;
  bullet?: string;
}
// The game's protection analysis: a grid of 128 columns across the view, filled coarse to fine (protectionmap.blk).
const ANALYSIS_GRID = 128, ANALYSIS_PASSES = [8, 4, 2, 1], ANALYSIS_ALPHA = 0.5;
const VERDICT_RGB: Record<Penetrability, [number, number, number]> = { effective: [40, 205, 70], chance: [255, 200, 0], ineffective: [235, 40, 40] };
export const VERDICT_LABELS: Record<Penetrability, string> = { effective: '可击穿', chance: '可能击穿', ineffective: '无法击穿' };
/** What the sight's indicator says beside the reticle: the verdict, the numbers behind it and why, if not plain. */
function reticleText(a: ShotAnalysis): [string, string] {
  const label = VERDICT_LABELS[a.verdict], lines: string[] = [];
  const numbers = Number.isFinite(a.armor) ? [`装甲 ${Math.round(a.armor)} 毫米`, `穿深 ${Math.round(a.pen)} 毫米`] : [];
  if (a.ricochet >= 0.01 && !a.reason.includes('跳弹')) numbers.push(`跳弹 ${Math.round(a.ricochet * 100)}%`);
  if (numbers.length) lines.push(numbers.map(uiText).join(' · '));
  if (a.reason !== label && a.reason !== '可击穿') lines.push(uiText(a.reason));
  return [uiText(label), lines.join('\n')];
}

const KIND_COLORS: Record<ModuleKind, number> = {
  crew: 0x3f8cff, ammo: 0xe0a526, fuel: 0xf07b2a, engine: 0x8a94a6, transmission: 0x6f7b8f,
  breech: 0x9aa3b5, turretDrive: 0x56b4a6, fcs: 0x56b4a6, radio: 0x56b4a6,
};
const STATE_COLORS = { damaged: 0xf2c94c, destroyed: 0xe5484d };
const SEGMENT_COLORS: Record<TrackKind, number> = {
  shell: 0xffc22e, penetrator: 0xff3b30, spall: 0xff9f0a, jet: 0x40c8ff, fragment: 0xffd60a, ricochet: 0xaeb4c2, spark: 0xffd27a, aim: 0x8b95a7,
};
const BURST_COLORS: Record<Burst['kind'], number> = { flash: 0xfff1c1, era: 0xffb347, explosion: 0xff6a00, fireball: 0xff7a1a, pressure: 0xff2d3a };
const toV = (v: Vec3) => new THREE.Vector3(...v);

function plateGeometry(points: Vec3[]) {
  const geometry = new THREE.BufferGeometry();
  const positions: number[] = [];
  for (let i = 1; i < points.length - 1; i++) positions.push(...points[0], ...points[i], ...points[i + 1]);
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  return geometry;
}
function moduleMesh(module: Module): THREE.Object3D {
  // Measured shapes render as their boxes, sharing one material so state colours apply to all.
  if (module.boxes) {
    const group = new THREE.Group(), material = new THREE.MeshStandardMaterial({ color: KIND_COLORS[module.kind], roughness: 0.6 });
    for (const b of module.boxes) {
      const size = toV(b.max).sub(toV(b.min)), center = toV(b.min).add(toV(b.max)).multiplyScalar(0.5);
      // Rounds of a rack keep a small gap so they read as individual shells.
      const shrink = module.kind === 'ammo' ? 0.85 : 1;
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(size.x * shrink, size.y * shrink, size.z * shrink), material);
      mesh.position.copy(center);
      group.add(mesh);
    }
    group.userData.material = material;
    return group;
  }
  const size = toV(module.max).sub(toV(module.min));
  const center = toV(module.min).add(toV(module.max)).multiplyScalar(0.5);
  const geometry = module.kind === 'crew'
    ? new THREE.CapsuleGeometry(Math.min(size.x, size.z) * 0.38, size.y * 0.45, 4, 10)
    : module.id === 'ammo-carousel' ? new THREE.CylinderGeometry(size.x / 2, size.x / 2, size.y, 24)
    : new THREE.BoxGeometry(size.x, size.y, size.z);
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: KIND_COLORS[module.kind], roughness: 0.6 }));
  mesh.position.copy(center);
  mesh.userData.module = module.id;
  mesh.userData.material = mesh.material;
  return mesh;
}

export const ShotScene = forwardRef<ShotSceneHandle, Props>(function ShotScene(props, ref) {
  const host = useRef<HTMLDivElement>(null);
  const latest = useRef(props);
  latest.current = props;
  const api = useRef<{ view: (v: CameraView) => void; update: () => void; rebuild: () => void; replay: () => void; analysis: () => void } | null>(null);
  const [error, setError] = useState('');
  useImperativeHandle(ref, () => ({ view: (v) => api.current?.view(v), replay: () => api.current?.replay() }), []);

  useEffect(() => {
    const element = host.current!;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    } catch {
      setError('当前浏览器无法启用 WebGL，无法显示三维模型。');
      return;
    }
    renderer.localClippingEnabled = true;
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    element.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 200);
    const orbit = new OrbitControls(camera, renderer.domElement);
    orbit.enableDamping = true;
    orbit.maxPolarAngle = Math.PI * 0.49;
    orbit.minDistance = 4;
    orbit.maxDistance = 40;
    scene.add(new THREE.HemisphereLight(0xffffff, 0x445066, 1.6));
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    sun.position.set(6, 10, 4);
    scene.add(sun);
    const ground = new THREE.GridHelper(30, 30, 0x8899aa, 0x8899aa);
    (ground.material as THREE.Material).transparent = true;
    (ground.material as THREE.Material).opacity = 0.25;
    scene.add(ground);

    const tank = new THREE.Group();
    const effects = new THREE.Group();
    // Inner parts the collision model lacks, from the game's x-ray model.
    const details = new THREE.Group();
    scene.add(tank, effects, details);
    // The real exterior stands in front of the damage model, which stays the target of the mouse and the shots.
    const appearance = garageAppearance(scene, renderer, tank, element, camera, orbit);
    let armorMeshes: THREE.Mesh[] = [];
    let moduleMeshes = new Map<string, THREE.Object3D>();
    const armorMaterial = new THREE.MeshStandardMaterial({ color: 0x6b7a4f, roughness: 0.85, metalness: 0.1, side: THREE.DoubleSide, flatShading: true });
    const turretMaterial = armorMaterial.clone();
    turretMaterial.color.set(0x76875a);
    // Running gear, barrel, sights and stowage of the game's model.
    const extMaterial = armorMaterial.clone();
    extMaterial.color.set(0x4b5442);
    // Spall liners (aramid fabric inside the armour): their own colour, half see-through in x-ray.
    const linerMaterial = armorMaterial.clone();
    linerMaterial.color.set(0xa77bf0);
    // Interior parts the simulation does not model (sights' electronics, radiators…), shown faintly in x-ray.
    const extraMaterial = new THREE.MeshStandardMaterial({ color: 0x9aa3ad, roughness: 0.8, transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide });
    let extras: THREE.Object3D[] = [];
    // Meshes (and outlines) of each damage-model part, to hide a reactive armour block once it has gone off.
    let partObjects = new Map<string, THREE.Object3D[]>();
    let hiddenPart: string | null = null;
    const edgeMaterial = new THREE.LineBasicMaterial({ color: 0x1d2433, transparent: true, opacity: 0.55 });
    const fuelMaterial = new THREE.MeshStandardMaterial({ color: KIND_COLORS.fuel, roughness: 0.6, side: THREE.DoubleSide });
    const detailMaterials: Partial<Record<PartCategory, THREE.Material>> = {};
    const detailMaterial = (kind: PartCategory) => detailMaterials[kind] ??= new THREE.MeshStandardMaterial(kind === 'spall'
      ? { color: CATEGORY_COLORS.spall, roughness: 0.7, side: THREE.DoubleSide, transparent: true, opacity: 0.26, depthWrite: false }
      : { color: CATEGORY_COLORS[kind], roughness: 0.62, metalness: 0.05, side: THREE.DoubleSide });
    /** Names of the parts in `details`, and of the inner parts the collision model has. */
    let detailNames = new Set<string>(), innerNames = new Set<string>();
    const empty = (group: THREE.Group) => {
      for (const child of [...group.children]) {
        group.remove(child);
        child.traverse((node) => (node as THREE.Mesh).geometry?.dispose());
      }
    };
    /** Marks a mesh with its part, for the x-ray shape that replaces it. */
    const named = (mesh: THREE.Mesh, name: string) => { mesh.userData.part = name; return mesh; };
    // Inner parts take the shape of the game's x-ray model. Those without one (most fuel tanks) keep the collision
    // shape, drawn flat-shaded as the game shows it, not smoothed over its welded corners.
    function shapeParts(parts?: XrayParts) {
      tank.traverse((node) => {
        const mesh = node as THREE.Mesh, name: string | undefined = mesh.userData.part;
        if (!mesh.isMesh || !name) return;
        const shape = parts?.get(name);
        if (shape) {
          if (mesh.geometry !== shape) { mesh.geometry.dispose(); mesh.geometry = shape; }
        } else if (!mesh.userData.flat) {
          const flat = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
          flat.computeVertexNormals();
          mesh.geometry.dispose();
          mesh.geometry = flat;
          mesh.userData.flat = true;
        }
      });
      empty(details);
      detailNames = new Set();
      for (const [name, shape] of parts ?? []) {
        const kind = innerNames.has(name) ? undefined : partCategory(name);
        if (!kind) continue;
        details.add(new THREE.Mesh(shape.clone(), detailMaterial(kind)));
        detailNames.add(name);
      }
      details.visible = latest.current.xray;
    }
    function loadParts() {
      const { vehicleId, model } = latest.current;
      void loadXrayParts(vehicleId).then((parts) => {
        if (api.current && latest.current.vehicleId === vehicleId && latest.current.model === model) shapeParts(parts);
      });
    }

    function rebuild() {
      const { model } = latest.current;
      empty(tank);
      empty(details);
      detailNames = new Set();
      innerNames = new Set();
      armorMeshes = [];
      moduleMeshes = new Map();
      extras = [];
      partObjects = new Map();
      hiddenPart = null;
      // Module meshes are new: replay the current result onto them.
      shown = undefined;
      if (model.mesh) {
        // The game's damage model: armour and exterior parts are the visible (and clickable) body; interior
        // parts are grouped under the module they belong to so damage states colour them.
        const owner = new Map<string, Module>();
        for (const module of model.modules) for (const name of module.parts ?? []) owner.set(name, module);
        for (const { part, zones } of model.mesh) {
          const geometry = new THREE.BufferGeometry();
          geometry.setAttribute('position', new THREE.Float32BufferAttribute(part.v.map((v) => v / 1000), 3));
          geometry.setIndex(part.i);
          geometry.computeVertexNormals();
          if (part.g === 'int') {
            innerNames.add(part.n);
            // The barrel and outer tanks are drawn with the inner parts but can be shot at from outside: the mouse
            // tests their collision shape, as the simulation does, whatever shape is on show.
            if (part.outside) armorMeshes.push(new THREE.Mesh(geometry.clone(), extMaterial));
            const module = owner.get(part.n);
            if (!module) {
              const mesh = named(new THREE.Mesh(geometry, /^(?:ex_)?fuel_tank/.test(part.n) ? fuelMaterial : extraMaterial), part.n);
              extras.push(mesh);
              tank.add(mesh);
              continue;
            }
            let group = moduleMeshes.get(module.id);
            if (!group) {
              group = new THREE.Group();
              group.userData.material = new THREE.MeshStandardMaterial({ color: KIND_COLORS[module.kind], roughness: 0.6, side: THREE.DoubleSide });
              moduleMeshes.set(module.id, group);
              tank.add(group);
            }
            group.add(named(new THREE.Mesh(geometry, group.userData.material), part.n));
            continue;
          }
          const mesh = new THREE.Mesh(geometry, part.l ? linerMaterial : part.g === 'ext' ? extMaterial : part.t ? turretMaterial : armorMaterial);
          mesh.userData.zones = zones;
          if (part.l) named(mesh, part.n);
          armorMeshes.push(mesh);
          const outline = new THREE.LineSegments(new THREE.EdgesGeometry(geometry, 35), edgeMaterial);
          tank.add(mesh, outline);
          partObjects.set(part.n, [mesh, outline]);
        }
        for (const module of model.modules) {
          if (moduleMeshes.has(module.id)) continue;
          const mesh = moduleMesh(module);
          moduleMeshes.set(module.id, mesh);
          tank.add(mesh);
        }
        loadParts();
        update();
        return;
      }
      for (const plate of model.plates) {
        const mesh = new THREE.Mesh(plateGeometry(plate.points), plate.part === 'turret' ? turretMaterial : armorMaterial);
        mesh.userData.zone = plate.zone;
        armorMeshes.push(mesh);
        tank.add(mesh);
        // Lofted silhouettes are many small triangles; their diagonals would clutter the outline.
        if (!plate.lofted) tank.add(new THREE.LineSegments(new THREE.EdgesGeometry(mesh.geometry), edgeMaterial));
      }
      // Cosmetic running gear and gun; the simulation does not use them.
      const trackMaterial = new THREE.MeshStandardMaterial({ color: 0x2b2f36, roughness: 0.95 });
      const wheelMaterial = new THREE.MeshStandardMaterial({ color: 0x4a5340, roughness: 0.8 });
      // Sized from the hull: road wheels fill the ground clearance, the track loop wraps them, an idler and a
      // sprocket lift its ends, and the hull sides (skirts) hide its upper run as on the real vehicle.
      const hullPoints = model.plates.filter((p) => p.part === 'hull').flatMap((p) => p.points);
      const floor = Math.min(...hullPoints.map((p) => p[1])), front = Math.max(...hullPoints.map((p) => p[0])), back = Math.min(...hullPoints.map((p) => p[0]));
      const R = clamp(floor * 0.68, 0.24, 0.36), pad = 0.08, cy = R + pad, endR = R * 0.82, endY = cy + R * 0.55;
      const xf = front - 0.3 - endR, xb = back + 0.15 + endR;
      const n = clamp(Math.round((xf - xb - endR * 2) / (R * 2.15)) + 1, 5, 7);
      const wheelX = Array.from({ length: n }, (_, i) => xf - endR - R * 0.6 - (i * (xf - xb - endR * 2 - R * 1.2)) / (n - 1));
      const outline = (grow: number) => {
        // Convex hull of the wheel circles, grown by `grow`.
        const pts: [number, number][] = [];
        for (const [x, y, r] of [...wheelX.map((x) => [x, cy, R]), [xf, endY, endR], [xb, endY, endR]])
          for (let k = 0; k < 24; k++) pts.push([x + (r + grow) * Math.cos((k / 24) * Math.PI * 2), y + (r + grow) * Math.sin((k / 24) * Math.PI * 2)]);
        pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
        const cross = (o: number[], a: number[], b: number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
        const half = (list: [number, number][]) => list.reduce<[number, number][]>((h, p) => { while (h.length >= 2 && cross(h[h.length - 2], h[h.length - 1], p) <= 0) h.pop(); h.push(p); return h; }, []);
        const lower = half(pts), upper = half([...pts].reverse());
        return [...lower.slice(0, -1), ...upper.slice(0, -1)].map(([x, y]) => new THREE.Vector2(x, y));
      };
      const shape = new THREE.Shape(outline(pad));
      shape.holes.push(new THREE.Path(outline(0.005).reverse()));
      const trackWidth = clamp(model.width * 0.17, 0.4, 0.64), trackZ = model.width / 2 - trackWidth / 2 - 0.08;
      const trackGeometry = new THREE.ExtrudeGeometry(shape, { depth: trackWidth, bevelEnabled: false, curveSegments: 4 });
      trackGeometry.translate(0, 0, -trackWidth / 2);
      const wheelGeometry = new THREE.CylinderGeometry(R, R, trackWidth * 0.8, 24), hubGeometry = new THREE.CylinderGeometry(R * 0.35, R * 0.35, trackWidth * 0.86, 12);
      const endGeometry = new THREE.CylinderGeometry(endR, endR, trackWidth * 0.8, 20);
      for (const side of [1, -1]) {
        const track = new THREE.Mesh(trackGeometry, trackMaterial);
        track.position.z = side * trackZ;
        tank.add(track);
        for (const [x, y, geometry] of [...wheelX.map((x) => [x, cy, wheelGeometry] as const), [xf, endY, endGeometry] as const, [xb, endY, endGeometry] as const]) {
          for (const [g, material] of [[geometry, wheelMaterial], [hubGeometry, trackMaterial]] as const) {
            const wheel = new THREE.Mesh(g, material);
            wheel.rotation.x = Math.PI / 2;
            wheel.position.set(x, y, side * trackZ);
            tank.add(wheel);
          }
        }
      }
      const gunLength = toV(model.gun.to).sub(toV(model.gun.from)).length();
      const gun = new THREE.Mesh(new THREE.CylinderGeometry(model.gun.radius, model.gun.radius * 1.15, gunLength, 16), turretMaterial);
      gun.rotation.z = Math.PI / 2;
      gun.position.copy(toV(model.gun.from).add(toV(model.gun.to)).multiplyScalar(0.5));
      tank.add(gun);
      for (const module of model.modules) {
        const mesh = moduleMesh(module);
        moduleMeshes.set(module.id, mesh);
        tank.add(mesh);
      }
      update();
    }

    // ---- Slow-motion replay of the shot: paths grow from their start, bursts swell and fade, modules
    // take their damage colour when the first fragment reaches them, fires keep flickering.
    const reduceMotion = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    // Paths are thin tubes (GL lines are always one pixel wide) with a dark sleeve so they read on light
    // and dark backgrounds alike; the undeflected line of fire stays a dashed line.
    const TUBE_RADIUS: Record<TrackKind, number> = { shell: 0.022, ricochet: 0.02, penetrator: 0.034, jet: 0.03, spall: 0.009, fragment: 0.009, spark: 0.006, aim: 0 };
    // The round itself (before and after the hit) stands out from the fragments: a white-hot core inside its
    // trail, drawn above them, and the rod-shaped body travelling at its head.
    const BODY: Partial<Record<TrackKind, { dart?: [number, number] }>> = {
      shell: { dart: [0.024, 0.45] }, ricochet: { dart: [0.022, 0.4] }, penetrator: { dart: [0.03, 0.4] }, jet: {},
    };
    const coreMaterial = new THREE.MeshBasicMaterial({ color: 0xfff4d6, transparent: true, depthTest: false, depthWrite: false });
    const dartGeometry = new THREE.CylinderGeometry(1, 0.55, 1, 12).translate(0, -0.5, 0);
    const dartMaterial = new THREE.MeshBasicMaterial({ color: 0xfffbe8, depthTest: false, depthWrite: false, transparent: true });
    const tubeGeometry = new THREE.CylinderGeometry(1, 1, 1, 8, 1, true).translate(0, 0.5, 0);
    const tubeMaterials = Object.fromEntries(Object.entries(SEGMENT_COLORS).map(([kind, color]) => [kind,
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: kind === 'spall' || kind === 'fragment' ? 0.9 : 1, depthTest: false, depthWrite: false })])) as Record<TrackKind, THREE.MeshBasicMaterial>;
    const sleeveMaterial = new THREE.MeshBasicMaterial({ color: 0x10141c, transparent: true, opacity: 0.45, depthTest: false, depthWrite: false });
    // The undeflected line of fire: dashes of tube, thick enough to compare with the rod's real path.
    const aimMaterial = new THREE.MeshBasicMaterial({ color: 0xe6ebf3, transparent: true, opacity: 0.95, depthTest: false, depthWrite: false });
    const DASH = 0.14, GAP = 0.08, AIM_RADIUS = 0.014;
    const up = new THREE.Vector3(0, 1, 0);
    const tipGeometry = new THREE.SphereGeometry(1, 10, 8);
    const tipMaterials = Object.fromEntries(Object.entries(SEGMENT_COLORS).map(([kind, color]) => [kind,
      new THREE.MeshBasicMaterial({ color: kind === 'shell' ? 0xfff6d5 : color, depthTest: false, blending: THREE.AdditiveBlending, transparent: true })])) as Record<TrackKind, THREE.MeshBasicMaterial>;
    const flameGeometry = new THREE.ConeGeometry(0.12, 0.5, 8);
    const flameMaterials = [0xff5a1f, 0xffa23a, 0xffd36b].map((color) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending }));
    const white = new THREE.Color(0xffffff);
    let shown: ShotResult | null | undefined = null;
    let timeline: Timeline | null = null;
    let playStart = 0;
    let live: { tracks: { track: Track; length: number; tube?: THREE.Mesh; sleeve?: THREE.Mesh; core?: THREE.Mesh; dashes?: THREE.Mesh[]; tip?: THREE.Mesh; dart?: THREE.Mesh; round?: THREE.Group; shard?: THREE.Mesh }[]; bursts: { burst: Burst; mesh: THREE.Mesh }[]; fires: { at: number; group: THREE.Group }[]; marker?: THREE.Mesh } = { tracks: [], bursts: [], fires: [] };

    // Fragments are small glowing shards that fly to where they stop.
    const shardGeometry = new THREE.SphereGeometry(1, 4, 2);
    const shardMaterials = Object.fromEntries((['spall', 'fragment', 'spark'] as const).map((kind) => [kind,
      new THREE.MeshBasicMaterial({ color: SEGMENT_COLORS[kind], transparent: true, opacity: 0.95, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending })]));
    loadRoundIndex();

    function clearEffects() {
      for (const child of [...effects.children]) {
        effects.remove(child);
        child.traverse((node) => {
          const mesh = node as THREE.Mesh;
          if (mesh.geometry && !mesh.userData.keepGeometry && !([tipGeometry, flameGeometry, tubeGeometry, dartGeometry, shardGeometry] as THREE.BufferGeometry[]).includes(mesh.geometry)) mesh.geometry.dispose();
          // Per-effect materials (bursts, marker) are disposed; the shared ones are kept.
          if (mesh.userData.ownMaterial) (mesh.material as THREE.Material).dispose();
        });
      }
      live = { tracks: [], bursts: [], fires: [] };
      timeline = null;
    }
    function buildEffects(result: ShotResult) {
      clearEffects();
      const { model } = latest.current;
      timeline = buildTimeline(result, model);
      playStart = performance.now() - (reduceMotion ? ((timeline.end + 1) / PACE) * 1000 : 0);
      // The round flies on as the penetrator (or ricochet) after its last stretch in the air, and is gone at its end.
      const shells = timeline.tracks.filter((track) => track.kind === 'shell');
      const after = timeline.tracks.find((track) => track.kind === 'penetrator') ?? timeline.tracks.find((track) => track.kind === 'ricochet');
      for (const track of timeline.tracks) {
        const span = toV(track.to).sub(toV(track.from)), length = span.length();
        let tube: THREE.Mesh | undefined, sleeve: THREE.Mesh | undefined, core: THREE.Mesh | undefined, dart: THREE.Mesh | undefined, dashes: THREE.Mesh[] | undefined, round: THREE.Group | undefined, shard: THREE.Mesh | undefined;
        const body = BODY[track.kind], lift = body ? 2 : 0;
        if (track.kind === 'aim') {
          const turn = new THREE.Quaternion().setFromUnitVectors(up, span.clone().normalize()), step = span.clone().normalize().multiplyScalar(DASH + GAP);
          dashes = [];
          for (let i = 0; i * (DASH + GAP) < length; i++) {
            for (const [material, r, order] of [[sleeveMaterial, AIM_RADIUS * 1.9, 3], [aimMaterial, AIM_RADIUS, 4]] as const) {
              const dash = new THREE.Mesh(tubeGeometry, material);
              dash.position.copy(toV(track.from)).addScaledVector(step, i);
              dash.quaternion.copy(turn);
              dash.renderOrder = order;
              dash.frustumCulled = false;
              dash.userData.r = r;
              dash.userData.i = i;
              effects.add(dash);
              dashes.push(dash);
            }
          }
        } else if (track.kind === 'shell' && length > 1e-4) {
          const { bullet, caliber, ammo, shellType } = latest.current;
          round = flightRound({ bullet, caliber, ammo, shellType, sheet: projectileSheet });
          round.quaternion.setFromUnitVectors(up, span.clone().normalize());
          round.position.copy(toV(track.from));
          round.visible = false;
          if (track === shells[shells.length - 1]) {
            round.userData.stays = !result.hit;
            round.userData.after = after;
          }
          effects.add(round);
        } else if (length > 1e-4 && (track.kind === 'spall' || track.kind === 'fragment' || track.kind === 'spark')) {
          shard = new THREE.Mesh(shardGeometry, shardMaterials[track.kind]);
          shard.quaternion.setFromUnitVectors(up, span.clone().normalize());
          shard.renderOrder = 6;
          shard.frustumCulled = false;
          const size = 0.72 + 0.56 * Math.abs(Math.sin(track.from[0] * 12.9898 + track.from[1] * 78.233 + track.from[2] * 37.719));
          shard.userData.r = (track.kind === 'spark' ? 0.016 : track.kind === 'fragment' ? 0.03 : 0.034) * size;
          shard.rotateY(size * 6.283);
          shard.visible = false;
          effects.add(shard);
        } else if (length > 1e-4 && track.kind !== 'penetrator') {
          const turn = new THREE.Quaternion().setFromUnitVectors(up, span.clone().normalize()), r = TUBE_RADIUS[track.kind];
          tube = new THREE.Mesh(tubeGeometry, tubeMaterials[track.kind]);
          tube.renderOrder = 3 + lift;
          tube.userData.r = r;
          sleeve = new THREE.Mesh(tubeGeometry, sleeveMaterial);
          sleeve.renderOrder = 2 + lift;
          sleeve.userData.r = r * 1.9;
          if (body) {
            core = new THREE.Mesh(tubeGeometry, coreMaterial);
            core.renderOrder = 4 + lift;
            core.userData.r = r * 0.42;
          }
          if (body?.dart) {
            dart = new THREE.Mesh(dartGeometry, dartMaterial);
            dart.renderOrder = 8;
            dart.scale.set(body.dart[0], body.dart[1], body.dart[0]);
            dart.quaternion.copy(turn);
            dart.frustumCulled = false;
            effects.add(dart);
          }
          for (const mesh of [tube, sleeve, core]) {
            if (!mesh) continue;
            mesh.position.copy(toV(track.from));
            mesh.quaternion.copy(turn);
            mesh.frustumCulled = false;
            effects.add(mesh);
          }
        }
        let tip: THREE.Mesh | undefined;
        if (track.kind === 'jet' || track.kind === 'ricochet') {
          tip = new THREE.Mesh(tipGeometry, tipMaterials[track.kind]);
          tip.scale.setScalar(track.kind === 'jet' ? 0.07 : 0.024);
          tip.renderOrder = 9;
          effects.add(tip);
        }
        live.tracks.push({ track, length, tube, sleeve, core, dashes, tip, dart, round, shard });
      }
      for (const burst of timeline.bursts) {
        const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), new THREE.MeshBasicMaterial({
          color: BURST_COLORS[burst.kind], transparent: true, depthWrite: false, blending: burst.kind === 'explosion' || burst.kind === 'pressure' ? THREE.NormalBlending : THREE.AdditiveBlending,
        }));
        mesh.userData.ownMaterial = true;
        mesh.position.copy(toV(burst.center));
        effects.add(mesh);
        live.bursts.push({ burst, mesh });
      }
      for (const fire of timeline.fires) {
        const group = new THREE.Group();
        group.position.copy(toV(fire.center));
        flameMaterials.forEach((material, i) => {
          const flame = new THREE.Mesh(flameGeometry, material);
          flame.position.set((i - 1) * 0.12, 0.2, (((i * 7) % 3) - 1) * 0.08);
          group.add(flame);
        });
        effects.add(group);
        live.fires.push({ at: fire.at, group });
      }
      if (result.hit) {
        const marker = new THREE.Mesh(new THREE.SphereGeometry(0.07, 16, 12), new THREE.MeshBasicMaterial({ color: result.outcome === 'pen' ? 0xff3b30 : 0x40c8ff, depthTest: false }));
        marker.userData.ownMaterial = true;
        marker.position.copy(toV(result.hit.point));
        effects.add(marker);
        live.marker = marker;
      }
    }
    function animate(now: number) {
      const { model, result } = latest.current;
      const t = timeline ? ((now - playStart) / 1000) * PACE : Infinity;
      showExterior();
      for (const { track, length, tube, sleeve, core, dashes, tip, dart, round, shard } of live.tracks) {
        const p = clamp((t - track.start) / Math.max(track.end - track.start, 1e-3), 0, 1);
        const head = [0, 1, 2].map((k) => track.from[k] + (track.to[k] - track.from[k]) * p) as Vec3;
        if (round) {
          const next: Track | undefined = round.userData.after;
          if (next && t >= next.start) {
            const q = clamp((t - next.start) / Math.max(next.end - next.start, 1e-3), 0, 1);
            round.visible = q < 1;
            round.position.set(...[0, 1, 2].map((k) => next.from[k] + (next.to[k] - next.from[k]) * q) as Vec3);
            round.quaternion.setFromUnitVectors(up, toV(next.to).sub(toV(next.from)).normalize());
            wearRound(round, next, q);
          } else {
            round.visible = t >= track.start && p > 0 && (p < 1 || !!round.userData.stays);
            round.position.set(...head);
            wearRound(round);
          }
        }
        if (shard) {
          shard.visible = t >= track.start && p > 0 && (p < 1 || track.kind === 'spall');
          shard.position.set(...head);
          shard.scale.set(shard.userData.r, shard.userData.r * 2.2, shard.userData.r);
        }
        if (dart) {
          // The penetrator stays where it stopped; the shell's body hands over to it at the armour.
          dart.visible = p > 0 && (p < 1 || track.kind === 'penetrator');
          dart.position.set(...head);
        }
        for (const mesh of [tube, sleeve, core]) {
          if (!mesh) continue;
          mesh.visible = t >= track.start && p > 0;
          mesh.scale.set(mesh.userData.r, Math.max(length * p, 1e-4), mesh.userData.r);
        }
        for (const dash of dashes ?? []) {
          const shown = clamp(length * p - dash.userData.i * (DASH + GAP), 0, DASH);
          dash.visible = t >= track.start && shown > 0;
          dash.scale.set(dash.userData.r, Math.max(shown, 1e-4), dash.userData.r);
        }
        if (tip) {
          tip.visible = p > 0 && p < 1;
          tip.position.set(...head);
        }
      }
      if (timeline) tubeMaterials.spark.opacity = 1 - clamp((t - timeline.hitAt - 0.25) / 0.5, 0, 1);
      for (const { burst, mesh } of live.bursts) {
        const q = (t - burst.start) / burst.duration, material = mesh.material as THREE.MeshBasicMaterial;
        if (burst.kind === 'flash' || burst.kind === 'era') {
          mesh.visible = q >= 0 && q < 1;
          mesh.scale.setScalar(burst.radius * (0.3 + 0.7 * clamp(q, 0, 1)));
          material.opacity = 1 - clamp(q, 0, 1);
        } else if (burst.kind === 'explosion' || burst.kind === 'pressure') {
          // Swells to the blast radius and stays as a faint sphere (the overpressure sphere fainter: it is large).
          mesh.visible = q >= 0;
          mesh.scale.setScalar(burst.radius * (0.15 + 0.85 * clamp(q, 0, 1)));
          const [from, to, rest] = burst.kind === 'pressure' ? [0.32, 0.22, 0.1] : [0.6, 0.42, 0.18];
          material.opacity = q < 1 ? from - to * clamp(q, 0, 1) : rest;
        } else {
          mesh.visible = q >= 0 && q < 1.8;
          mesh.scale.setScalar(burst.radius * (0.25 + 0.95 * clamp(q, 0, 1)));
          material.opacity = q < 1 ? 0.9 - 0.5 * q : 0.4 * (1 - (q - 1) / 0.8);
        }
      }
      live.fires.forEach(({ at, group }, i) => {
        group.visible = t >= at;
        group.children.forEach((flame, k) => flame.scale.set(1, 0.75 + 0.35 * Math.abs(Math.sin(now * 0.011 + i * 1.7 + k * 2.3)), 1));
      });
      if (live.marker) live.marker.visible = !timeline || t >= timeline.hitAt;
      // The reactive armour block that went off is gone from then on.
      const hide = timeline?.era && t >= timeline.era.at ? timeline.era.part : null;
      if (hide !== hiddenPart) {
        for (const object of partObjects.get(hiddenPart ?? '') ?? []) object.visible = true;
        for (const object of partObjects.get(hide ?? '') ?? []) object.visible = false;
        hiddenPart = hide;
      }
      // Ammunition cooking off shakes the vehicle for a moment.
      const since = timeline?.shakeAt !== undefined ? t - timeline.shakeAt : -1;
      const shake = since >= 0 && since < 0.6 ? (1 - since / 0.6) * 0.05 * Math.sin(since * 90) : 0;
      tank.position.set(shake, Math.abs(shake) * 0.5, shake * 0.6);
      effects.position.copy(tank.position);
      appearance.surface?.position.copy(tank.position);
      for (const [id, mesh] of moduleMeshes) {
        const module = model.modules.find((m) => m.id === id);
        if (!module) continue;
        const state = result?.modules[id]?.state ?? 'ok', at = timeline?.arrivals[id] ?? Infinity;
        const material = mesh.userData.material as THREE.MeshStandardMaterial;
        const reached = state !== 'ok' && t >= at;
        if (reached && t - at < 0.12) material.color.copy(white);
        else material.color.set(reached ? STATE_COLORS[state as 'damaged' | 'destroyed'] : KIND_COLORS[module.kind]);
        material.emissive.set(reached && state === 'destroyed' ? 0x5a0d0f : 0x000000);
      }
    }
    /** Until this moment every frame is drawn; a view at rest is drawn twice a second, for parts that load late. */
    let awake = 0;
    const wake = () => { awake = performance.now() + 1000; };
    function replay() {
      wake();
      if (timeline) playStart = performance.now() - (reduceMotion ? ((timeline.end + 1) / PACE) * 1000 : 0);
    }
    /** The exterior once it has loaded: solid, or a faint shell round the inner parts in x-ray. */
    function showExterior() {
      const surface = appearance.surface;
      if (!surface) return;
      const { xray } = latest.current;
      ghostSurface(surface, xray, analysisShader);
      tank.visible = details.visible = xray;
      if (appearance.mounted) appearance.mounted.visible = !xray;
      if (!xray) return;
      // The shell replaces the armour plates; liners without an x-ray shape of their own stay.
      for (const mesh of armorMeshes) mesh.visible = /^spall_liner/.test(mesh.userData.part ?? '') && !detailNames.has(mesh.userData.part);
      for (const [, outline] of partObjects.values()) outline.visible = false;
      for (const extra of extras) extra.visible = true;
      for (const mesh of moduleMeshes.values()) mesh.visible = true;
    }
    function update() {
      wake();
      appearance.update(latest.current.vehicleId, true);
      const { result, xray } = latest.current;
      const see = xray;
      for (const material of [armorMaterial, turretMaterial, extMaterial, linerMaterial]) {
        material.transparent = see;
        material.opacity = see ? (material === linerMaterial ? 0.8 : 0.16) : 1;
        material.depthWrite = !see;
      }
      for (const extra of extras) extra.visible = see;
      edgeMaterial.opacity = see ? 0.35 : 0.55;
      for (const mesh of moduleMeshes.values()) mesh.visible = see;
      if (result !== shown) {
        shown = result;
        if (result) buildEffects(result);
        else clearEffects();
      }
      animate(performance.now());
    }
    function view(v: CameraView) {
      const { model } = latest.current;
      // Narrow (portrait) views need more distance to keep the whole vehicle in frame.
      // Roughly a person's eye level a few vehicle lengths away, as the vehicle is seen on the battlefield.
      const r = Math.max(model.length, 5) * 1.55 * Math.max(1, 1.1 / camera.aspect), y = model.height * 0.45;
      const positions: Record<CameraView, [number, number, number]> = {
        front: [r, y + 0.4, 0.001], side: [0.001, y + 0.4, r], rear: [-r, y + 0.4, 0.001], oblique: [r * 0.92, y + r * 0.36, r * 0.98], top: [r * 0.3, r, r * 0.2],
      };
      camera.position.set(...positions[v]);
      orbit.target.set(0, y, 0);
      orbit.update();
      appearance.frame();
    }
    api.current = { view, update, rebuild, replay, analysis: () => scheduleAnalysis() };

    // ---- Protection analysis: the game's green / yellow / red over the vehicle. A screen-space grid
    // (protectionmap.blk: 128 columns, passes from 8× coarser down to full) is blended onto the armour in its
    // shader, so the colours keep to the model's outline; the sight's indicator runs the same test.
    const analysisUniforms = {
      analysisMap: { value: new THREE.DataTexture(new Uint8Array(4), 1, 1) },
      // The grid's size on the drawing buffer and the buffer's height (device pixels); whether it is shown.
      analysisSize: { value: new THREE.Vector2(1, 1) }, analysisTop: { value: 1 }, analysisOn: { value: 0 },
    };
    const analysisShader: SurfaceShader = {
      key: 'protection-analysis', uniforms: analysisUniforms,
      head: 'uniform sampler2D analysisMap;\nuniform vec2 analysisSize;\nuniform float analysisTop;\nuniform float analysisOn;\n',
      tail: `if (analysisOn > 0.5) {
            vec4 verdict = texture2D(analysisMap, vec2(gl_FragCoord.x / analysisSize.x, 1.0 - (analysisTop - gl_FragCoord.y) / analysisSize.y));
            gl_FragColor = vec4(gl_FragColor.rgb * (1.0 - verdict.a) + verdict.rgb, max(gl_FragColor.a, verdict.a * 0.7));
          }`,
    };
    for (const material of [armorMaterial, turretMaterial, extMaterial, linerMaterial]) {
      material.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, analysisUniforms);
        shader.fragmentShader = analysisShader.head + shader.fragmentShader.replace('#include <dithering_fragment>', '#include <dithering_fragment>\n' + analysisShader.tail);
      };
      material.customProgramCacheKey = () => 'protection-analysis';
    }
    let grid = { cols: 1, rows: 1, cell: 1, data: new Uint8Array(4) };
    const sizeAnalysis = () => {
      const w = element.clientWidth, h = element.clientHeight, cell = w / ANALYSIS_GRID, rows = Math.max(1, Math.ceil(h / cell));
      grid = { cols: ANALYSIS_GRID, rows, cell, data: new Uint8Array(ANALYSIS_GRID * rows * 4) };
      analysisUniforms.analysisMap.value.dispose();
      // Premultiplied colours, filtered so the cells blend into one another as in the game.
      const texture = new THREE.DataTexture(grid.data, grid.cols, grid.rows);
      texture.magFilter = texture.minFilter = THREE.LinearFilter;
      texture.needsUpdate = true;
      analysisUniforms.analysisMap.value = texture;
      const ratio = renderer.getPixelRatio();
      analysisUniforms.analysisSize.value.set(w * ratio, rows * cell * ratio);
      analysisUniforms.analysisTop.value = renderer.domElement.height;
    };
    const sight = new THREE.Raycaster(), ndc = new THREE.Vector2();
    /** The line of fire through a point of the view (CSS pixels from its top left). */
    const lineAt = (x: number, y: number, w: number, h: number) => {
      ndc.set((x / w) * 2 - 1, -(y / h) * 2 + 1);
      sight.setFromCamera(ndc, camera);
      return { origin: camera.position.toArray() as Vec3, direction: sight.ray.direction.toArray() as Vec3 };
    };
    /** Paints a block of grid cells (row 0 at the top) with a verdict, or clears it. */
    const fillCells = (gx: number, gy: number, size: number, verdict: Penetrability | undefined) => {
      const { cols, rows, data } = grid, [r, g, b] = verdict ? VERDICT_RGB[verdict] : [0, 0, 0], a = verdict ? ANALYSIS_ALPHA : 0;
      for (let y = gy; y < Math.min(gy + size, rows); y++)
        for (let x = gx; x < Math.min(gx + size, cols); x++) {
          const i = ((rows - 1 - y) * cols + x) * 4;
          data[i] = r * a; data[i + 1] = g * a; data[i + 2] = b * a; data[i + 3] = a * 255;
        }
    };
    let analysisRun = 0, settle: ReturnType<typeof setTimeout> | undefined;
    /** Fills the grid pass by pass, coarse first, a slice of each frame so the page stays responsive. */
    const runAnalysis = () => {
      const run = ++analysisRun;
      grid.data.fill(0);
      analysisUniforms.analysisOn.value = 0;
      const { analyze, overlay, result } = latest.current;
      const w = element.clientWidth, h = element.clientHeight;
      if (!analyze || !overlay || result || !w || !h) return;
      let pass = 0, index = 0;
      const slice = () => {
        if (run !== analysisRun) return;
        const until = performance.now() + 10;
        let size = ANALYSIS_PASSES[pass], cols = Math.ceil(grid.cols / size), rows = Math.ceil(grid.rows / size);
        while (performance.now() < until) {
          if (index >= cols * rows) {
            if (++pass >= ANALYSIS_PASSES.length) break;
            size = ANALYSIS_PASSES[pass]; cols = Math.ceil(grid.cols / size); rows = Math.ceil(grid.rows / size); index = 0;
            continue;
          }
          const gx = (index % cols) * size, gy = Math.floor(index / cols) * size;
          index++;
          const { origin, direction } = lineAt((gx + size / 2) * grid.cell, (gy + size / 2) * grid.cell, w, h);
          fillCells(gx, gy, size, analyze(origin, direction)?.verdict);
        }
        analysisUniforms.analysisMap.value.needsUpdate = true;
        analysisUniforms.analysisOn.value = 1;
        element.dataset.analysis = pass < ANALYSIS_PASSES.length ? 'running' : 'done';
        if (pass < ANALYSIS_PASSES.length) requestAnimationFrame(slice);
      };
      element.dataset.analysis = 'running';
      requestAnimationFrame(slice);
    };
    // The sight's indicator: a reticle in the verdict's colour that follows the mouse over the vehicle.
    const reticle = document.createElement('div');
    reticle.className = 'shot-reticle';
    reticle.setAttribute('aria-hidden', 'true');
    reticle.innerHTML = '<svg viewBox="-20 -20 40 40"><circle r="9"/><path d="M-18 0H-12M12 0H18M0 -18V-12M0 12V18"/><circle class="dot" r="1.6"/></svg><span><b></b><small></small></span>';
    element.appendChild(reticle);
    const reticleVerdict = reticle.querySelector('b')!, reticleDetail = reticle.querySelector('small')!;
    let aim: { x: number; y: number } | null = null, aiming = false;
    const showReticle = () => {
      aiming = false;
      const { analyze } = latest.current, rect = renderer.domElement.getBoundingClientRect();
      const line = aim && lineAt(aim.x, aim.y, rect.width, rect.height);
      const analysis = line && analyze ? analyze(line.origin, line.direction) : null;
      if (!aim || !analysis) {
        reticle.style.display = 'none';
        if (renderer.domElement.style.cursor === 'none') renderer.domElement.style.cursor = 'grab';
        return;
      }
      const [label, detail] = reticleText(analysis);
      reticle.style.display = 'block';
      reticle.style.transform = `translate(${aim.x}px, ${aim.y}px)`;
      reticle.dataset.verdict = analysis.verdict;
      reticle.classList.toggle('flip', aim.x > rect.width - 230);
      reticleVerdict.textContent = label;
      reticleDetail.textContent = detail;
    };
    const aimAt = (point: { x: number; y: number } | null) => {
      aim = point;
      if (!aiming) { aiming = true; requestAnimationFrame(showReticle); }
    };
    /** The view moved or the matchup changed: hide the colours now, analyse again once the camera has come to rest. */
    const scheduleAnalysis = () => {
      wake();
      analysisRun++;
      analysisUniforms.analysisOn.value = 0;
      delete element.dataset.analysis;
      clearTimeout(settle);
      settle = setTimeout(runAnalysis, 180);
      if (aim) aimAt(aim);
    };
    orbit.addEventListener('change', scheduleAnalysis);

    // Fire on a click that is not a camera drag; the shot follows the view ray.
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let down: { x: number; y: number } | null = null;
    const pick = (event: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.set(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
      raycaster.setFromCamera(pointer, camera);
      return raycaster.intersectObjects(armorMeshes, false)[0];
    };
    const onDown = (event: PointerEvent) => { down = event.isPrimary && event.button === 0 ? { x: event.clientX, y: event.clientY } : null; };
    const onUp = (event: PointerEvent) => {
      if (!event.isPrimary || event.button !== 0 || !down || Math.hypot(event.clientX - down.x, event.clientY - down.y) > 6) { down = null; return; }
      down = null;
      const hit = pick(event);
      if (!hit) return;
      const origin = camera.position.clone();
      const direction = hit.point.clone().sub(origin).normalize();
      latest.current.onShoot(origin.toArray() as Vec3, direction.toArray() as Vec3);
    };
    let hovered: Zone | null = null;
    const onMove = (event: PointerEvent) => {
      if (event.buttons) { aimAt(null); return; }
      const hit = pick(event);
      const zone = ((hit?.object.userData.zone ?? hit?.object.userData.zones?.[hit.faceIndex ?? -1]) as Zone | undefined) ?? null;
      // Over the vehicle the sight's indicator takes the place of the mouse cursor.
      const sighted = !!hit && !!latest.current.analyze && event.pointerType === 'mouse';
      renderer.domElement.style.cursor = hit ? (sighted ? 'none' : 'crosshair') : 'grab';
      const rect = renderer.domElement.getBoundingClientRect();
      aimAt(sighted ? { x: event.clientX - rect.left, y: event.clientY - rect.top } : null);
      if (zone !== hovered) { hovered = zone; latest.current.onHover(zone); }
    };
    const onLeave = () => {
      aimAt(null);
      if (hovered) { hovered = null; latest.current.onHover(null); }
    };
    renderer.domElement.addEventListener('pointerdown', onDown);
    renderer.domElement.addEventListener('pointerup', onUp);
    renderer.domElement.addEventListener('pointermove', onMove);
    renderer.domElement.addEventListener('pointerleave', onLeave);

    const resize = () => {
      const { clientWidth: w, clientHeight: h } = element;
      if (!w || !h) return;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      sizeAnalysis();
      scheduleAnalysis();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    resize();
    rebuild();
    view('oblique');
    let frame = 0, nextIdle = 0, drawnAnalysis: string | undefined;
    const loop = () => {
      frame = requestAnimationFrame(loop);
      orbit.update();
      const now = performance.now(), analysis = element.dataset.analysis;
      const playing = !!timeline && (live.fires.length > 0 || ((now - playStart) / 1000) * PACE < timeline.end + 2);
      if (now >= awake && now < nextIdle && !playing && analysis !== 'running' && analysis === drawnAnalysis) return;
      drawnAnalysis = analysis;
      nextIdle = now + 500;
      animate(now);
      renderer.render(scene, camera);
    };
    loop();
    return () => {
      appearance.dispose();
      cancelAnimationFrame(frame);
      analysisRun++;
      clearTimeout(settle);
      observer.disconnect();
      orbit.removeEventListener('change', scheduleAnalysis);
      orbit.dispose();
      analysisUniforms.analysisMap.value.dispose();
      reticle.remove();
      renderer.domElement.removeEventListener('pointerdown', onDown);
      renderer.domElement.removeEventListener('pointerup', onUp);
      renderer.domElement.removeEventListener('pointermove', onMove);
      renderer.domElement.removeEventListener('pointerleave', onLeave);
      scene.traverse((node) => {
        const mesh = node as THREE.Mesh;
        mesh.geometry?.dispose();
        const material = mesh.material as THREE.Material | THREE.Material[] | undefined;
        (Array.isArray(material) ? material : material ? [material] : []).forEach((m) => m.dispose());
      });
      [fuelMaterial, ...Object.values(detailMaterials), ...Object.values(shardMaterials)].forEach((material) => material.dispose());
      shardGeometry.dispose();
      renderer.dispose();
      renderer.domElement.remove();
      api.current = null;
    };
  }, []);

  useEffect(() => { api.current?.rebuild(); }, [props.model]);
  useEffect(() => { api.current?.update(); }, [props.result, props.xray, props.vehicleId, props.overlay, props.ammo, props.caliber, props.shellType]);
  useEffect(() => { api.current?.analysis(); }, [props.analyze, props.overlay, props.result, props.model]);

  return (
    <div className="shot-scene" ref={host}>
      {error && <p className="shot-scene-error" role="alert">{uiText(error)}</p>}
    </div>
  );
});

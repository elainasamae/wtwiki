import * as THREE from 'three';
import type { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
// The site's list of exteriors. Data/shot/exterior/index.json is the shorter list of the paint workshop's tools.
import catalogue from './exterior-models.json';
import { loadExteriorModel } from './exteriorModel';
import { mountedAppearance, mountedVehicles } from './mountedAppearance';

const models: Record<string, string> = { ...catalogue };
let ready = false, latest: Promise<void> | undefined;
/** The server adds new vehicles and renews changed ones by itself, so its lists win over those of this build. */
const latestLists = () => latest ??= Promise.all(([['/shot/exterior/index.json', models], ['/shot/exterior/loaded/index.json', mountedVehicles]] as const)
  .map(([url, target]) => fetch(url, { signal: AbortSignal.timeout(8000) }).then(async response => {
    if (response.ok) Object.assign(target, await response.json());
  }).catch(() => { /* the lists of this build */ }))).then(() => { ready = true; });
if (typeof location !== 'undefined' && !/kind=(?:aviation|helicopter)/.test(location.search)) void latestLists();

export function garageAppearance(scene: THREE.Scene, renderer: THREE.WebGLRenderer, fallback: THREE.Group, host: HTMLElement,
  camera: THREE.PerspectiveCamera, orbit: OrbitControls, onChange?: () => void) {
  let selection = '';
  let enabled = false;
  let waiting: [string, boolean] | undefined;
  let request: AbortController | undefined;
  let loaded: Awaited<ReturnType<typeof loadExteriorModel>> | undefined;
  let mounts: ReturnType<typeof mountedAppearance> | undefined;
  let lighting: THREE.WebGLRenderTarget | undefined;

  let bounds: THREE.Box3 | undefined;
  let framedFallback: THREE.Object3D | undefined;

  // Fit the whole vehicle, including barrel and aerials, to the selected view.
  function frame() {
    if (!enabled || !bounds || bounds.isEmpty()) return;
    camera.updateMatrixWorld();
    const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
    const up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
    const back = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 2);
    const size = bounds.getSize(new THREE.Vector3());
    const center = bounds.min.clone().add(new THREE.Vector3(size.x * 0.43, size.y * 0.32, size.z * 0.5));
    const tanY = Math.tan(THREE.MathUtils.degToRad(camera.getEffectiveFOV() / 2));
    let distance = orbit.minDistance;
    for (const x of [bounds.min.x, bounds.max.x]) for (const y of [bounds.min.y, bounds.max.y]) for (const z of [bounds.min.z, bounds.max.z]) {
      const corner = new THREE.Vector3(x, y, z).sub(center);
      const width = Math.abs(corner.dot(right)) / (tanY * camera.aspect);
      const height = Math.abs(corner.dot(up)) / tanY;
      distance = Math.max(distance, corner.dot(back) + 1.04 * Math.max(width, height));
    }
    orbit.maxDistance = Math.max(orbit.maxDistance, distance);
    orbit.target.copy(center);
    camera.position.copy(center).addScaledVector(back, distance);
    orbit.update();
  }

  function show() {
    const visible = enabled && !!loaded;
    if (loaded) loaded.model.visible = visible;
    if (mounts) mounts.model.visible = enabled;
    // The parts inside stay with the exterior round them where a scene shows both.
    fallback.visible = !visible || !!fallback.userData.withExterior;
    if (visible) host.dataset.exterior = selection;
    else delete host.dataset.exterior;
    if (enabled && mounts?.count) {
      host.dataset.mounted = String(mounts.count);
      host.dataset.mountedDetailed = String(mounts.detailed);
    } else {
      delete host.dataset.mounted;
      delete host.dataset.mountedDetailed;
    }
    onChange?.();
  }

  function unload() {
    request?.abort();
    mounts?.dispose();
    mounts = undefined;
    bounds = undefined;
    framedFallback = undefined;
    if (loaded) {
      scene.remove(loaded.model);
      loaded.dispose();
      loaded = undefined;
    }
    show();
  }

  function reflections() {
    if (!lighting) {
      const studio = new RoomEnvironment();
      const generator = new THREE.PMREMGenerator(renderer);
      try { lighting = generator.fromScene(studio, 0.04); }
      finally { studio.dispose(); generator.dispose(); }
    }
    return lighting.texture;
  }

  function light(model: THREE.Object3D) {
    const environment = reflections();
    model.traverse(object => {
      if (!(object instanceof THREE.Mesh)) return;
      for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
        if (material.isMeshStandardMaterial) {
          material.envMap = environment;
          material.envMapIntensity = 0.55;
        }
      }
    });
  }

  async function requestModel(file: string, signal: AbortSignal) {
    const asset = await loadExteriorModel('/shot/exterior/' + file, signal);
    if (signal.aborted) { asset.dispose(); return; }
    try { light(asset.model); }
    catch (error) { asset.dispose(); throw error; }
    loaded = asset;
    scene.add(asset.model);
    bounds = new THREE.Box3().setFromObject(asset.model);
    if (mounts?.count) bounds.expandByObject(mounts.model);
    show();
    frame();
  }

  return {
    frame,
    get surface() { return enabled ? loaded?.model : undefined; },
    /** The weapons mounted on it. */
    get mounted() { return mounts?.model; },
    update(id: string, exterior: boolean) {
      if (!ready) {
        waiting = [id, exterior];
        void latestLists().then(() => { const next = waiting; waiting = undefined; if (next) this.update(...next); });
        return;
      }
      enabled = exterior;
      if (id !== selection) {
        unload();
        selection = id;
        request = undefined;
      }
      if (enabled && !request && models[id]) {
        request = new AbortController();
        const signal = request.signal;
        mounts = mountedAppearance(id, signal, light, show);
        scene.add(mounts.model);
        requestModel(models[id], signal).catch(error => {
          if (!signal.aborted) console.warn('Vehicle exterior unavailable:', id, error);
        });
      }
      show();
      // The legacy scene replaces its placeholder when the vehicle mesh arrives.
      if (enabled && !loaded && mounts?.count && fallback.children[0] && fallback.children[0] !== framedFallback) {
        framedFallback = fallback.children[0];
        bounds = new THREE.Box3().setFromObject(fallback).expandByObject(mounts.model);
        frame();
      }
    },
    dispose() { waiting = undefined; unload(); lighting?.dispose(); },
  };
}

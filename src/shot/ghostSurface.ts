// The vehicle's real exterior round its inner parts: solid from outside, a faint shell in the x-ray view.
import * as THREE from 'three';

interface Look { transparent: boolean; opacity: number; depthWrite: boolean; alphaTest: number; side: THREE.Side }
/** Fragment shader code to add to the surface: declarations and what follows its last step. */
export interface SurfaceShader { key: string; uniforms: Record<string, THREE.IUniform>; head: string; tail: string }

function eachMaterial(surface: THREE.Object3D, use: (material: THREE.Material) => void) {
  surface.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    for (const material of Array.isArray(node.material) ? node.material : [node.material]) if (material) use(material);
  });
}
function prepare(material: THREE.Material, extra?: SurfaceShader) {
  const { transparent, opacity, depthWrite, alphaTest, side } = material;
  material.userData.look = { transparent, opacity, depthWrite, alphaTest, side } satisfies Look;
  if (!(material instanceof THREE.MeshStandardMaterial)) return;
  // The camouflage shader sets the surface opaque: let it keep the material's opacity.
  const compile = material.onBeforeCompile, cacheKey = material.customProgramCacheKey;
  material.onBeforeCompile = (shader, renderer) => {
    compile.call(material, shader, renderer);
    shader.fragmentShader = shader.fragmentShader.replace('diffuseColor.a = 1.0;', 'diffuseColor.a = opacity;');
    if (!extra) return;
    Object.assign(shader.uniforms, extra.uniforms);
    shader.fragmentShader = extra.head + shader.fragmentShader.replace('#include <dithering_fragment>', '#include <dithering_fragment>\n' + extra.tail);
  };
  material.customProgramCacheKey = () => (extra?.key ?? 'ghost') + ':' + cacheKey.call(material);
  material.needsUpdate = true;
}

/** Shows the surface solid or as a faint shell; does nothing when it already is. */
export function ghostSurface(surface: THREE.Object3D, ghost: boolean, extra?: SurfaceShader) {
  if (!surface.userData.ghostReady) {
    surface.userData.ghostReady = true;
    eachMaterial(surface, (material) => { if (!material.userData.look) prepare(material, extra); });
  }
  if (surface.userData.ghost === ghost) return;
  surface.userData.ghost = ghost;
  eachMaterial(surface, (material) => {
    const look: Look = material.userData.look;
    if (ghost) Object.assign(material, { transparent: true, opacity: Math.min(look.opacity, 0.07), depthWrite: false, alphaTest: 0, side: THREE.FrontSide });
    else Object.assign(material, look);
    material.needsUpdate = true;
  });
}

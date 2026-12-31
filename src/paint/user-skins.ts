import * as T from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { configText, leaf, userFiles, type Source } from './skin-archive';
import { readBitmap, readImage } from './skin-bitmap';
import { mountPreview, optionalStore, previewSlots, storeTexture, type AircraftView } from './preview-mounts';
export { userFiles } from './skin-archive';
import { environment, scenes, say, studioLights } from './studio';

const TEXTURE_EXTS = ['.dds', '.tga', '.png', '.jpg', '.jpeg'] as const;
const stripExt = (name: string) => name.replace(/^\*+|\*+$/g, '').replace(/\.(tga|dds|png|jpe?g)$/i, '');
const normal = (path: string) => stripExt(leaf(path)).replace(/(_c|_d|_a)$/i, '');
const isAuxMap = (path: string) =>
  /(?:^|_)(n|normal|norm|ao|damaged|damage|dmg|nm)(?:_[acd])?$/i.test(stripExt(leaf(path)));
const bad = () => new Error(say('涂装文件过大、格式不受支持或已损坏。', 'Skin is too large, unsupported or damaged.'));
function resolveTarget(files: Source, to: string): string | undefined {
  const direct = leaf(to).replace(/^\*+|\*+$/g, '');
  if (files.has(direct)) return direct;
  const stem = stripExt(direct);
  for (const ext of TEXTURE_EXTS) {
    const candidate = stem + ext;
    if (files.has(candidate)) return candidate;
  }
  return undefined;
}

export function skinInfo(vehicle: string) {
  return { vehicle, extra: new Map<string, string>(), normals: new Map<string, string>(),
    missingNormals: new Map<string, string>(), overlays: new Set<string>(), conflicts: new Set<string>(),
    scale: 1, rotation: 0 };
}

export async function bindingsForSkin(
  files: Source, parts: string[], missing = new Map<string, string>(), info?: ReturnType<typeof skinInfo>,
) {
  const rules = new Map<string, string>();
  const slots = [...new Set(parts)];
  const scores = new Map<string, number>();
  const add = (from: string, to: string, explicit = false, overlay = false) => {
    const stem = stripExt(leaf(from));
    if (info && /_n$/.test(stem) && !/(?:_dmg|_damaged|_damage)_n$/.test(stem)) {
      const key = stem.slice(0, -2);
      const target = resolveTarget(files, to);
      if (target) {
        info.normals.set(key, target);
        info.missingNormals.delete(key);
      } else if (explicit) info.missingNormals.set(key, leaf(to));
      return;
    }
    if (isAuxMap(from)) return;
    // Match the full slot first. A suffix alias is safe only if it identifies one slot.
    const exact = slots.find(p => p.toLowerCase() === stem);
    const alias = normal(from);
    const aliases = exact ? [] : slots.filter(p => normal(p) === alias);
    const part = exact ?? (aliases.length === 1 ? aliases[0] : undefined);
    // Classify an explicit BLK assignment by its source slot. The author's
    // destination may be called e.g. central_n_ao.dds even for a color slot.
    const target = resolveTarget(files, to);
    const prior = part ? rules.get(part) : info?.extra.get(stem);
    if (explicit && target && prior && prior !== target && isAuxMap(target) &&
        info && [...info.normals.values()].includes(target)) {
      info.conflicts.add(stem + ' → ' + target);
      return;
    }
    if (!part) {
      if (info && (explicit || (storeTexture(stem) && !files.has(info.vehicle + '.blk')))) {
        if (target) {
          info.extra.set(stem, target);
          missing.delete(stem);
        } else missing.set(stem, leaf(to));
      }
      return;
    }
    const score = (explicit ? 2 : 0) + (exact ? 1 : 0);
    if ((scores.get(part) ?? -1) > score) return;
    if (!target) {
      if (explicit) missing.set(part, leaf(to));
      return;
    }
    scores.set(part, score);
    missing.delete(part);
    rules.set(part, target);
    if (overlay) info?.overlays.add(part);
    else info?.overlays.delete(part);
  };
  for (const path of files.keys()) if (!path.endsWith('.blk')) add(path, path);
  const own = info && info.vehicle.toLowerCase() + '.blk';
  for (const [path, file] of files) {
    if (!path.endsWith('.blk') || (own && files.has(own) && path !== own)) continue;
    const source = (await configText(file))
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/[^\r\n]*/g, '');
    if (info) {
      const scale = Number(source.match(/\bscale\s*:\s*r\s*=\s*([+-]?[\d.]+)/i)?.[1]);
      const rotation = Number(source.match(/\brotation\s*:\s*r\s*=\s*([+-]?[\d.]+)/i)?.[1]);
      if (scale >= 0.1 && scale <= 10) info.scale = scale;
      if (Number.isFinite(rotation)) info.rotation = rotation % 360;
    }
    for (const block of source.matchAll(/(?:replace_tex|set_tex)\s*\{([^{}]*)\}/gi)) {
      const from = block[1].match(/\bfrom\s*:\s*t\s*=\s*["']([^"']+)["']/i)?.[1];
      const to = block[1].match(/\bto\s*:\s*t\s*=\s*["']([^"']+)["']/i)?.[1];
      if (from && to) add(from, to, true, /^set_tex/i.test(block[0]) &&
        /\bparam\s*:\s*t\s*=\s*["']camo_skin_tex["']/i.test(block[1]));
    }
  }
  return rules;
}

async function texture(source: Source, path: string, max: number, packed: boolean, renderer: T.WebGLRenderer) {
  const file = source.get(path)!;
  let map: T.Texture, original: number;
  if (/\.(dds|tga)$/.test(path)) {
    const bitmap = await readBitmap(file, path.endsWith('.dds'), max);
    original = bitmap.original;
    if (bitmap.format !== undefined) {
      const ext = bitmap.format === T.RGB_ETC1_Format ? 'WEBGL_compressed_texture_etc1' : 'EXT_texture_compression_bptc';
      if (!renderer.extensions.has(ext)) throw Error(say('设备不支持这种 DDS 压缩格式。', 'Unsupported DDS compression on this device.'));
      map = new T.CompressedTexture([bitmap], bitmap.width, bitmap.height, bitmap.format);
    } else map = new T.DataTexture(bitmap.data, bitmap.width, bitmap.height);
  } else {
    const result = await readImage(file, max);
    original = result.original;
    map = new T.Texture(result.image);
  }
  map.flipY = false;
  map.generateMipmaps = !(map instanceof T.CompressedTexture);
  map.minFilter = map.generateMipmaps ? T.LinearMipmapLinearFilter : T.LinearFilter;
  map.wrapS = map.wrapT = T.RepeatWrapping;
  map.magFilter = T.LinearFilter;
  map.colorSpace = packed ? T.NoColorSpace : T.SRGBColorSpace;
  map.needsUpdate = true;
  return { map, original };
}

// Mirror tools/shot-exteriors/pack.py without allocating two more full-size bitmaps.
// WT packs smoothness in red, metalness in blue and the normal XY in alpha / green.
export function packedShader(source: string) {
  const normal = T.ShaderChunk.normal_fragment_maps.replace(
    'vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;',
    `vec2 wtXY = vec2(wtSurface.a * 2.0 - 1.0, 1.0 - wtSurface.g * 2.0);
     vec3 mapN = vec3(wtXY, sqrt(max(0.0, 1.0 - dot(wtXY, wtXY))));`,
  );
  return source
    .replace('#include <roughnessmap_fragment>',
      'vec4 wtSurface = texture2D(normalMap, vNormalMapUv); float roughnessFactor = 1.0 - wtSurface.r;')
    .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = wtSurface.b;')
    .replace('#include <normal_fragment_maps>', normal);
}

function mappedTexture(texture: T.Texture, base: T.Texture | null, camouflageUV: boolean, anisotropy: number) {
  const mapped = texture.clone();
  if (base) {
    mapped.offset.copy(base.offset);
    mapped.repeat.copy(base.repeat);
    mapped.center.copy(base.center);
    mapped.rotation = base.rotation;
    mapped.matrixAutoUpdate = base.matrixAutoUpdate;
    mapped.matrix.copy(base.matrix);
    mapped.wrapS = base.wrapS;
    mapped.wrapT = base.wrapT;
    mapped.channel = base.channel;
    if (!(mapped instanceof T.CompressedTexture)) mapped.flipY = base.flipY;
  }
  if (camouflageUV) {
    mapped.channel = 1;
    mapped.wrapS = mapped.wrapT = T.RepeatWrapping;
  }
  mapped.anisotropy = anisotropy;
  mapped.needsUpdate = true;
  return mapped;
}

type Finish = { compile: T.MeshStandardMaterial['onBeforeCompile']; key: string };
type GroundLayers = {
  finish: Finish;
  tile?: T.Texture;
  overlay?: T.Texture;
  transform: T.Matrix3;
};

/** A 100% pattern repeats twice on UV1. The exterior shader already does
 * that and applies the GLB transform, so adjust around the tile center. */
export function patternTransform(scale: number, degrees: number, target = new T.Matrix3()) {
  return target.setUvTransform(0, 0, 1 / scale, 1 / scale, T.MathUtils.degToRad(degrees), 0.5, 0.5);
}

/** A bitmap may cover multiple materials, each with its own UV transform and physical properties. */
export function previewMaterial(
  mat: T.MeshStandardMaterial,
  texture: T.Texture | undefined,
  preserveSurface: boolean,
  camouflageUV: boolean,
  anisotropy: number,
  packed?: T.Texture,
  ground?: GroundLayers,
) {
  // clone() keeps the glTF surface properties but drops the editor's draft shader hooks.
  const next = preserveSurface || ground ? mat.clone() : new T.MeshStandardMaterial({
    map: mat.map,
    normalMap: mat.normalMap,
    normalScale: mat.normalScale?.clone(),
    color: texture ? 0xffffff : mat.color,
    roughness: 0.78,
    metalness: 0,
    side: mat.side,
    alphaTest: mat.alphaTest,
  });
  if (texture) {
    const mapped = mappedTexture(texture, mat.map, camouflageUV, anisotropy);
    next.map = mapped;
    next.addEventListener('dispose', () => mapped.dispose());
  }
  if (packed) {
    const normal = mappedTexture(packed, mat.normalMap ?? mat.map, false, anisotropy);
    normal.colorSpace = T.NoColorSpace;
    next.normalMap = normal;
    next.normalMapType = T.TangentSpaceNormalMap;
    next.metalnessMap = next.roughnessMap = null;
    next.addEventListener('dispose', () => normal.dispose());
  }
  if (ground || packed) {
    next.customProgramCacheKey = () => ['wt-skin-v2', ground?.finish.key, !!ground?.overlay, !!packed].join(':');
    next.onBeforeCompile = (shader, renderer) => {
      if (ground) {
        // Keep the vehicle's paint mask, native shading, UV1 and the fallback
        // projection for fittings. Never call the editor's draft shader.
        ground.finish.compile.call(next, shader, renderer);
        if (ground.tile) shader.uniforms.exteriorTile.value = ground.tile;
        shader.uniforms.skinTransform = { value: ground.transform };
        shader.fragmentShader = 'uniform mat3 skinTransform;\n' +
          shader.fragmentShader.replace(/texture2D\(exteriorTile, ([^)]+)\)/g,
            'texture2D(exteriorTile, (skinTransform * vec3($1, 1.)).xy)');
        if (ground.overlay) {
          shader.uniforms.skinOverlay = { value: ground.overlay };
          shader.fragmentShader = 'uniform sampler2D skinOverlay;\n' +
            shader.fragmentShader.replace('#include <color_fragment>', `
              #include <color_fragment>
              vec4 detail = texture2D(skinOverlay, vMapUv);
              diffuseColor.rgb = mix(diffuseColor.rgb, detail.rgb, detail.a);`);
        }
      }
      if (packed) shader.fragmentShader = packedShader(shader.fragmentShader);
    };
  }
  return next;
}

/** The viewer never writes to project layers or the draft store. */
export async function previewSkin(
  files: File[],
  model: T.Object3D,
  slots: Record<string, string>,
  camo: (mat: string) => string | undefined,
  sceneIndex: number,
  vehicle: string,
  modelFile: string,
  aircraftView?: AircraftView,
  finishes: ReadonlyMap<string, Finish> = new Map(),
) {
  const source = await userFiles(files, vehicle), parts = [...new Set(Object.values(slots))];
  const auxiliary = previewSlots(modelFile);
  const extras = new Map<string, string>();
  if (!aircraftView) model.traverseVisible(obj => {
    if (!(obj instanceof T.Mesh)) return;
    const name = obj.material.name;
    if (!slots[name] && auxiliary[name]) extras.set(name, auxiliary[name]);
  });
  const names = Object.keys(slots).map(camo).filter((c): c is string => !!c);
  const missing = new Map<string, string>();
  const info = skinInfo(vehicle);
  const rules = await bindingsForSkin(source, [...parts, ...names, ...extras.values()], missing, info);
  const accessories = new Set<string>();
  for (const part of extras.values()) {
    if (!rules.has(part) && !info.normals.has(normal(part))) continue;
    if (!parts.includes(part)) parts.push(part);
    accessories.add(part);
  }
  if (!rules.size && !parts.some(part => info.normals.has(normal(part)))) {
    if (missing.size) throw Error(say('缺少可用的彩色贴图 ', 'Missing usable color texture ') + [...missing.values()].join(', '));
    throw Error(say('未匹配到当前载具的彩色贴图，请先选择对应载具。', 'No color textures matched. Select the corresponding vehicle first.'));
  }
  const view = document.createElement('dialog');
  view.className = 'paint-dialog studio-skin';
  view.setAttribute('aria-label', say('涂装预览', 'Skin preview'));
  view.style.overflowWrap = 'anywhere';
  const head = document.createElement('h2'), close = document.createElement('button'), select = document.createElement('select');
  close.textContent = say('关闭', 'Close');
  head.append(say('涂装预览', 'Skin preview'), select, close);
  scenes().forEach((s, i) => select.add(new Option(s, String(i))));
  select.value = String(sceneIndex);
  select.setAttribute('aria-label', say('场景', 'Scene'));
  const renderer = new T.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  const tip = document.createElement('p'), scene = new T.Scene(), copy = model.clone(true), box = new T.Box3().setFromObject(copy);
  const maps = new Map<string, T.Texture>(), normals = new Map<string, T.Texture>();
  const materials = new Set<T.Material>();
  const mounts = aircraftView && mountPreview(copy, aircraftView, auxiliary);
  const grid = new T.GridHelper(32, 32, 0x899bad, 0x899bad);
  grid.material.transparent = true;
  grid.material.opacity = document.documentElement.dataset.theme === 'dark' ? 0.13 : 0.26;
  grid.position.y = box.min.y - 0.02;
  scene.add(copy, grid);
  const { light, skyLight } = studioLights(scene, aircraftView ? 1.7 : 1.5);
  const env = environment(scene, light, skyLight, grid, box);
  const camera = aircraftView?.camera.clone() ?? new T.PerspectiveCamera(36, 1, 0.03, 500);
  const controls = new OrbitControls(camera, renderer.domElement);
  renderer.domElement.style.background = 'var(--tile)';
  const free = () => {
    controls.dispose();
    env.clear();
    grid.dispose();
    for (const mat of materials) mat.dispose();
    mounts?.dispose();
    for (const m of [...maps.values(), ...normals.values()]) {
      (m.image as ImageBitmap)?.close?.();
      m.dispose();
    }
    renderer.dispose();
    // This context belongs exclusively to the modal. Release it before another 4K import.
    renderer.forceContextLoss();
    view.remove();
  };
  try {
    const warnings: string[] = [];
    const reduced = new Set<string>();
    const addonParts = new Set<string>();
    if (mounts) {
      const available = [...info.extra.keys()].filter(key => storeTexture(key) || mounts.available.has(key));
      try {
        for (const part of await mounts.attach(available)) {
          parts.push(part);
          addonParts.add(part);
          rules.set(part, info.extra.get(part)!);
          info.extra.delete(part);
        }
      } catch {
        for (const part of available) mounts.failed.add(part);
        warnings.push(say('外挂模型加载失败，已保留机体预览。', 'Could not load fittings. Airframe preview retained.'));
      }
    }
    if (rules.size > 36) throw bad();
    const packed = new Map<string, string>();
    for (const part of parts) {
      const name = info.normals.get(normal(part));
      if (name) packed.set(part, name);
      const absent = info.missingNormals.get(normal(part));
      if (absent) warnings.push(say('缺少材质贴图 ', 'Missing material map ') + absent);
    }
    const small = matchMedia('(max-width: 760px)').matches;
    const limit = Math.min(small ? 2048 : 4096, renderer.capabilities.maxTextureSize);
    let remaining = small ? 24 * 1024 ** 2 : 96 * 1024 ** 2;
    const colors = new Set(rules.values()), surfaces = new Set(packed.values());
    let pending = colors.size + surfaces.size;
    async function load(name: string, target: Map<string, T.Texture>, surface: boolean) {
      try {
        let max = limit;
        // Reserve space for later attachments and surface maps on small devices.
        const available = remaining - (--pending * 512 ** 2);
        while (max * max > available && max > 512) max /= 2;
        if (max * max > remaining) throw bad();
        const { map, original } = await texture(source, name, max, surface, renderer);
        target.set(name, map);
        const { width, height } = map.image as { width: number; height: number };
        remaining -= width * height;
        if (original > max) reduced.add(original + ' → ' + Math.max(width, height));
      } catch (e) {
        const message = name + ' · ' + (e instanceof Error ? e.message : bad().message);
        if (!surface) throw Error(message);
        warnings.push(say('材质使用原装贴图 ', 'Using original material instead of ') + message);
      }
    }
    for (const name of colors) await load(name, maps, false);
    for (const name of surfaces) await load(name, normals, true);
    const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    const used = new Map<string, string>();
    const transform = patternTransform(info.scale, info.rotation);
    const layered = new Map<string, string>();
    let adjustable = false;
    copy.traverse((obj) => {
      if (!(obj instanceof T.Mesh)) return;
      const mat = obj.material as T.MeshStandardMaterial;
      const accessory = extras.get(mat.name);
      const part: string = obj.userData.previewPart ?? slots[mat.name] ?? accessory;
      if (!part) return;
      if (accessory && !accessories.has(part)) return;
      const local = rules.get(part);
      const pattern = accessory ? undefined : rules.get(camo(mat.name) || '');
      const finish = finishes.get(mat.name);
      // replace_tex replaces the part itself. set_tex(camo_skin_tex) paints
      // over the camouflage, including on areas with zero overlay alpha.
      const overlay = !!local && info.overlays.has(part);
      const ground = finish && (overlay || !local) ? {
        finish, transform, tile: pattern ? maps.get(pattern) : undefined,
        overlay: overlay ? maps.get(local) : undefined,
      } : undefined;
      const key = local ?? pattern;
      if (key) used.set(part, key);
      if (ground && (pattern || overlay)) {
        adjustable = true;
        if (overlay) layered.set(part, pattern ?? say('原装迷彩', 'Original camouflage'));
        if (ground.tile) ground.tile.anisotropy = maxAniso;
        if (ground.overlay) ground.overlay.anisotropy = maxAniso;
      }
      const next = previewMaterial(
        mat, key && !ground ? maps.get(key) : undefined, !!aircraftView || !!accessory,
        !aircraftView && !accessory && !rules.has(part) && !!obj.geometry.attributes.uv1, maxAniso,
        normals.get(packed.get(part) ?? ''), ground,
      );
      materials.add(next);
      obj.material = next;
    });
    if (!used.size && !normals.size) throw Error(warnings.join(' · ') || bad().message);
    const defaults = parts.length - used.size;
    const summary = document.createElement('summary'), details = document.createElement('details');
    const optional = new Set([...info.extra.keys()].filter(part => mounts && !mounts.failed.has(part)
      && (mounts.available.has(part) || optionalStore(part))));
    const skipped = info.extra.size - optional.size;
    summary.textContent = defaults
      ? say(
        `共 ${parts.length} 个部件 · ${used.size} 个使用导入贴图 · ${defaults} 个沿用原装`,
        `${parts.length} parts · ${used.size} using imported textures · ${defaults} using originals`,
      )
      : say(`已应用 ${used.size} 个部件的彩色贴图`, `Imported color textures on ${used.size} parts`);
    if (skipped) summary.textContent += say(` · ${skipped} 项未加载`, ` · ${skipped} not loaded`);
    if (optional.size) summary.textContent += say(` · ${optional.size} 项其他挂载`, ` · ${optional.size} other stores`);
    summary.style.cursor = 'pointer';
    details.append(summary);
    const note = (text: string, parent: HTMLElement = details) => {
      const item = document.createElement('small');
      item.style.display = 'block';
      item.textContent = text;
      parent.append(item);
    };
    for (const part of parts) {
      const row = document.createElement('div');
      const prefix = addonParts.has(part) ? say('外挂 · ', 'Store · ')
        : accessories.has(part) ? say('附件 · ', 'Accessory · ') : '';
      row.textContent = prefix +
        part + ' → ' + (used.get(part) ?? say('原装贴图', 'Original texture'));
      details.append(row);
      if (layered.has(part)) note(say('底层迷彩 · ', 'Base camouflage · ') + layered.get(part));
      const n = packed.get(part);
      if (n && normals.has(n)) note(say('法线与材质 · ', 'Normal and material · ') + n);
    }
    for (const [part, name] of info.extra) {
      if (optional.has(part)) continue;
      const reason = mounts?.failed.has(part)
        ? say('外挂资源加载失败 · ', 'Store asset unavailable · ')
        : say('当前模型未加载 · ', 'Not present on this model · ');
      note(reason + part + ' → ' + name);
    }
    if (optional.size) {
      const other = document.createElement('details'), title = document.createElement('summary');
      title.textContent = say('其他挂载与弹药（本次不展示）', 'Other stores and ammunition (not displayed)');
      other.append(title);
      for (const part of optional) {
        const reason = mounts?.available.has(part)
          ? say('其他挂点方案 · ', 'Alternative configuration · ')
          : say('未装配或模型不含 · ', 'Not fitted or not in model · ');
        note(reason + part + ' → ' + info.extra.get(part), other);
      }
      details.append(other);
    }
    const status: string[] = [];
    if (normals.size) status.push(say(`已应用 ${normals.size} 张法线与材质贴图`, `${normals.size} normal/material maps applied`));
    if (reduced.size) status.push(say('预览尺寸 ', 'Preview resized ') + [...reduced].join(', ') + ' px');
    if (info.conflicts.size) warnings.push(say('彩色和材质配置冲突，保留先前的彩色贴图 · ',
      'Conflicting color and material assignments, kept the earlier color map · ') + [...info.conflicts].join(', '));
    if (missing.size) warnings.push(say('缺少可用的彩色贴图 ', 'Missing usable color texture ') + [...missing.values()].join(', '));
    tip.textContent = [...warnings, ...status, say(
      '拖动旋转，滚轮缩放。不覆盖草稿。', 'Drag to rotate, scroll to zoom. Draft unchanged.',
    )].join(' · ');
    if (mounts && addonParts.size) {
      const label = document.createElement('label'), toggle = document.createElement('input');
      toggle.type = 'checkbox';
      toggle.checked = true;
      label.append(toggle, say(' 显示外挂', ' Show stores'));
      head.insertBefore(label, close);
      toggle.onchange = () => { mounts.show(toggle.checked); draw(); };
    }

    view.append(head, renderer.domElement);
    if (adjustable) {
      const bar = document.createElement('div');
      bar.style.cssText = 'display:flex;gap:6px 16px;flex-wrap:wrap;margin:8px 0';
      const knob = (label: string, value: number, min: number, max: number, unit: string) => {
        const wrap = document.createElement('label'), input = document.createElement('input');
        const out = document.createElement('span');
        wrap.style.cssText = 'display:flex;align-items:center;gap:6px;flex:1 1 250px;min-width:0';
        input.style.cssText = 'flex:1;min-width:45px;width:100px';
        out.style.cssText = 'min-width:4em;text-align:right;font-variant-numeric:tabular-nums';
        input.type = 'range';
        input.min = String(min);
        input.max = String(max);
        input.value = String(Math.round(value));
        input.setAttribute('aria-label', label);
        out.textContent = input.value + unit;
        input.oninput = () => {
          out.textContent = input.value + unit;
          patternTransform(scale.valueAsNumber / 100, rotation.valueAsNumber, transform);
          draw();
        };
        wrap.append(label, input, out);
        bar.append(wrap);
        return input;
      };
      const scale = knob(say('迷彩尺寸', 'Camo scale'), info.scale * 100, Math.min(25, info.scale * 100), Math.max(200, info.scale * 100), '%');
      const rotation = knob(say('迷彩旋转', 'Camo rotation'), ((info.rotation + 540) % 360) - 180, -180, 180, '°');
      view.append(bar);
    }
    view.append(details, tip);
    document.body.append(view);
    view.showModal();
    close.onclick = () => view.close();
    const center = box.getCenter(new T.Vector3()), radius = box.getSize(new T.Vector3()).length() / 2;
    controls.target.copy(aircraftView?.target ?? center);
    controls.minDistance = aircraftView ? 0.5 : radius * 0.25;
    controls.maxDistance = aircraftView ? 160 : radius * 7;
    const draw = () => renderer.render(scene, camera);
    const resize = () => {
      const width = renderer.domElement.clientWidth, height = renderer.domElement.clientHeight;
      if (!width || !height) return;
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      // Preserve the visible editor area even in portrait dialogs.
      if (aircraftView) camera.zoom = aircraftView.camera.zoom * Math.min(1, camera.aspect / aircraftView.camera.aspect);
      camera.updateProjectionMatrix();
      draw();
    };
    env.apply(sceneIndex);
    if (!aircraftView) {
      const aspect = renderer.domElement.clientWidth / renderer.domElement.clientHeight;
      camera.position.copy(center)
        .addScaledVector(new T.Vector3(1, 0.55, 1.2).normalize(), (radius * 3.25) / Math.min(aspect, 1));
    }
    controls.update();
    resize();
    select.onchange = () => {
      env.apply(+select.value);
      draw();
    };
    controls.addEventListener('change', draw);
    const observer = new ResizeObserver(resize);
    observer.observe(renderer.domElement);
    view.onclose = () => {
      observer.disconnect();
      free();
    };
  } catch (e) {
    free();
    throw e;
  }
}

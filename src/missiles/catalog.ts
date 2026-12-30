import { DEFAULTS, GROUND_DEFAULTS, SURFACE_DEFAULTS, type Dataset, type Missile, type MissileCategory } from './physics';

/**
 * Entries with the same display name (e.g. us_aim4d_falcon & us_aim4g_falcon, atam_mistral & atam_mistral_a129,
 * su_kh_25mp & su_kh_25mp_cw) get a clean distinguishing suffix derived from their IDs so dropdowns, lists, and
 * charts can tell them apart unambiguously.
 */
function formatMissileSuffix(raw: string) {
  const cleaned = raw.replace(/_/g, ' ').trim();
  const aim = cleaned.match(/^aim(\d+[a-z0-9]*)$/i);
  if (aim) return `AIM-${aim[1].toUpperCase()}`;
  return cleaned.toUpperCase();
}
export function distinguishNamesakes(missiles: Missile[]) {
  const byName = new Map<string, Missile[]>();
  for (const m of missiles) {
    const key = (m.nameZh ?? '') + '|' + m.name;
    byName.set(key, [...(byName.get(key) ?? []), m]);
  }
  for (const group of byName.values()) {
    if (group.length < 2) continue;
    const shortest = group.reduce((a, b) => (b.id.length < a.id.length ? b : a));
    const othersExtendShortest = group.every((m) => m === shortest || m.id.startsWith(shortest.id + '_'));
    if (othersExtendShortest) {
      for (const m of group) {
        if (m === shortest) continue;
        const note = formatMissileSuffix(m.id.slice(shortest.id.length + 1));
        if (m.nameZh) m.nameZh += `（${note}）`;
        m.name += ` (${note})`;
        if (m.nameEn) m.nameEn += ` (${note})`;
      }
      continue;
    }
    const split = group.map((m) => m.id.split('_'));
    let prefix = 0;
    while (split.every((parts) => parts.length > prefix + 1 && parts[prefix] === split[0][prefix])) prefix++;
    let suffix = 0;
    while (split.every((parts) => parts.length - suffix - 1 > prefix && parts[parts.length - 1 - suffix] === split[0][split[0].length - 1 - suffix])) suffix++;
    for (let i = 0; i < group.length; i++) {
      const m = group[i];
      const parts = split[i];
      const diff = parts.slice(prefix, parts.length - suffix).join('_') || m.id;
      // Different launch platforms can share a display name across catalogues.
      const platform: Record<string, [string, string]> = {
        il_python_5: ['空射', 'Air-launched'], sam_il_python_5_sam: ['地射', 'Surface-launched'],
        atam_mistral: ['空射', 'Air-launched'], atam_mistral_a129: ['A129', 'A129'],
        sam_atam_mistral_sam: ['地射', 'Surface-launched'],
      };
      const [zhNote, note] = platform[m.id] ?? [formatMissileSuffix(diff), formatMissileSuffix(diff)];
      if (m.nameZh) m.nameZh += `（${zhNote}）`;
      m.name += ` (${note})`;
      if (m.nameEn) m.nameEn += ` (${note})`;
    }
  }
}

export type MissileMode = 'aam' | 'agm' | 'sam';
export const CATALOGS = {
  aam: {
    category: 'air-to-air' as MissileCategory,
    label: '空空导弹',
    defaults: DEFAULTS,
    selected: ['us_aim_120a', 'su_r_27er'],
    placeholder: '搜索 AIM-120、R-73…',
    note: '目标航向：0° 同向远离，180° 迎面，90° 横向。目标保持匀速、等高。',
  },
  agm: {
    category: 'air-to-ground' as MissileCategory,
    label: '空对地导弹',
    defaults: GROUND_DEFAULTS,
    selected: ['us_agm_65d', 'su_kh_29t'],
    placeholder: '搜索 AGM-65、Kh-29…',
    note: '空对地默认目标高度与速度为 0；高度表示地表海拔，可调整移动目标的速度和航向。',
  },
  sam: {
    category: 'surface-to-air' as MissileCategory,
    label: '地对空导弹',
    defaults: SURFACE_DEFAULTS,
    selected: ['sam_152mm_mim146', 'sam_239mm_9m331'],
    placeholder: '搜索 毒刺、红缨、9M331…',
    note: '默认从静止地面平台发射；导弹初速另计游戏参数中的弹射速度。目标保持匀速、等高，制导采用近似模型。',
  },
};
export const missileModes: MissileMode[] = ['aam', 'agm', 'sam'];
export const catalogUrl = (mode: MissileMode) => `/${CATALOGS[mode].category}-ballistics.json`;
/** Validate the fields used immediately by the picker and simulation before publishing a catalogue. */
export async function loadCatalog(mode: MissileMode, signal: AbortSignal): Promise<Dataset> {
  const response = await fetch(catalogUrl(mode), { signal: AbortSignal.any([signal, AbortSignal.timeout(30000)]) });
  if (!response.ok) throw Error();
  const data: Dataset = await response.json();
  if (!Array.isArray(data?.missiles) || !data.missiles.length || data.missiles.some(m =>
    typeof m?.id !== 'string' || !m.id || typeof m.name !== 'string' || typeof m.file !== 'string' ||
    !Number.isFinite(m.rocket?.mass) || !Number.isFinite(m.rocket.caliber) || !Number.isFinite(m.rocket.timeLife) ||
    (m.rocket.guidance?.opticalSeeker?.targetSignatureType != null &&
      typeof m.rocket.guidance.opticalSeeker.targetSignatureType !== 'string')
  )) throw Error();
  return data;
}

export const modeQuery = (mode: MissileMode) => (mode === 'aam' ? '' : `?type=${mode}`);
export function queryMode(): MissileMode {
  const value = new URLSearchParams(location.search).get('type');
  return value === 'sam' || value === 'agm' ? value : 'aam';
}

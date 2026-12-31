import { chineseWeapon, roundTypes } from './displayNames';
import type { JsonObject } from './types';

// These are display aliases. Keep the underlying identifiers for matching and search.
const radarModes: Record<string, string> = {
  ranging: '测距', track: '跟踪', acquisition: '截获', mti: '动目标显示（MTI）',
  ground_search: '对地搜索', surfaceSearch: '对海搜索', surfaceMtiSearch: '地表动目标搜索（MTI）',
  pulseLong: '长脉冲', pulseShort: '短脉冲', pulseShortStc: '短脉冲（STC）',
  GTMTrack: '地面目标跟踪', gtmTrack: '地面目标跟踪', GTMTwsTrack: '地面目标边扫边跟（TWS）',
  seaTrack: '海面目标跟踪', hprfAcm: '高重频空战（ACM）', hprfVelocitySearch: '高重频速度搜索',
};

export function radarModeText(name: string) {
  return Object.hasOwn(radarModes, name) ? radarModes[name] : name;
}

export function sensorTitle(name: string) {
  return name.replace(/^Phalanx Search Radar$/, '密集阵搜索雷达')
    .replace(/^Phalanx Track Radar$/, '密集阵跟踪雷达')
    .replace(/^viking$/, '维京（Viking）')
    .replace(/ TA$/, ' 目标搜索雷达（TA）').replace(/ TT$/, ' 目标跟踪雷达（TT）');
}

export function aircraftGunName(name: string) {
  return name.replace(/^(Turret|炮塔) — (.+)$/, (_, _prefix, gun: string) =>
    '炮塔 — ' + chineseWeapon(gun).replace(/\bType (\d+)(?:-(\d+))?/g,
      (_match, type: string, variant?: string) => type + ' 式' + (variant ? '-' + variant : ''))
      .replace(/\bBrowning\b/g, '勃朗宁').replace(/\bBerezin\b/g, '别列津'));
}

export function engineName(name: string | null) {
  return name?.replace(/ series (\d+)$/i, ' 第 $1 系列').replace(/ type (\d+)$/i, ' $1 型') ?? null;
}

export function roundName(name: string) {
  if (Object.hasOwn(roundTypes, name)) return roundTypes[name];
  const model = /^(.+)_(M\d+[A-Z0-9]*)$/.exec(name);
  return model && Object.hasOwn(roundTypes, model[1]) ? model[2] + ' ' + roundTypes[model[1]] : name;
}

const ammoTypes: Record<string, string> = {
  Ball: '普通弹', Smoke: '烟雾弹', Shrapnel: '榴霰弹', Napalm: '凝固汽油弹',
  'ATGM (tandem)': '串联战斗部反坦克导弹', Common: '常规弹',
  'SP Common': '特种常规弹', 'AC shell': '榴弹（AC）',
};

export function ammoType(name: string) {
  return name.split('/').map(part => Object.hasOwn(ammoTypes, part) ? ammoTypes[part] : part).join('/');
}

const modAliases: Record<string, string> = {
  HVAR: 'HVAR 火箭弹', 'HVAR/RP-3': 'HVAR / RP-3 火箭弹', 'FFV UNI-pod': 'FFV UNI-pod 吊舱',
  'AIM-92 Stinger': 'AIM-92 毒刺', 'Flamm C 250': 'Flamm C 250 燃烧弹',
  'Flamm C 500': 'Flamm C 500 燃烧弹', 'R4/M HL modification': 'R4/M HL 改型',
  'Pave Tack': '铺路钉瞄准吊舱（Pave Tack）', 'Effetto Pronto da 100': '100 毫米破甲弹（Effetto Pronto）',
};

export function modificationLabel(name: string, mod: JsonObject) {
  if (Object.hasOwn(modAliases, name)) return modAliases[name];
  if (/\p{Script=Han}/u.test(name)) return name;
  // Some English shot/shell suffixes are ambiguous. Use only a single explicit belt type.
  if (/\b(shot|shell)\b/i.test(name)) {
    const gun = Array.isArray(mod.ammunition) && mod.ammunition.length === 1 ? mod.ammunition[0] as JsonObject : null;
    const belt = Array.isArray(gun?.belts) && gun.belts.length === 1 ? gun.belts[0] as JsonObject : null;
    const kind = typeof belt?.name === 'string' && /\p{Script=Han}/u.test(belt.name) ? belt.name : '';
    const model = name.replace(/\b(shot|shell)\b/i, '').trim().replace(/^(\d+)pdr\s+/, '$1 磅 ').replace(/\s+/g, ' ');
    return model + ' ' + (kind ? kind.replace(/弹?$/, '弹') : '炮弹');
  }
  return name.replace(/^Omni-purpose ([\d.]+) mm ammunition belt$/, '$1 毫米通用弹链')
    .replace(/^([\d.]+) mm ammunition belt with API-T shells$/, '$1 毫米穿甲燃烧曳光弹链（API-T）')
    .replace(/ year (\d{4})$/, '（$1 年型）')
    .replace(/^([\d.]+) mm /, '$1 毫米 ').replace(/^([\d.]+) cm /, '$1 厘米 ')
    .replace(/^([\d.]+) inch /, '$1 英寸 ').replace(/^Type[ -](\d+(?:-I)?) /, '$1 式 ')
    .replace(/^Type R80 SURA$/, 'R80 型 SURA 火箭弹');
}

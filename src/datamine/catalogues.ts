import { groups, numberValue, type AmmoEntry } from './core';
import { burnText, missileParameters, speedText, type MissileBlock } from '../missiles/parameters';
import { eraLabel, moduleLabel, typeLabel } from './translations';
import { chineseSite, uiText } from '../shared/site-language';

export const catalogues = {
  ammunition: { label: '弹药数据', noun: '弹药', files: '武器', groups, placeholder: '搜索弹药名称、武器或文件，如 M829、FB-10A…', note: '数据完全相同的弹药已合并为一条，并列出使用它的全部武器与弹链；参数不同的同名弹药仍分别保留。原始射程等参数不等同于实战表现。' },
  vehicles: { label: '载具数据', noun: '载具', files: '载具配置', groups: { all: '全部载具', ground: '陆战载具', aircraft: '飞机 / 直升机', naval: '海战载具' }, placeholder: '搜索载具中文名、型号或文件，如 T-90M、豹 2A6…', note: '包含飞机、直升机、陆战和海战原始配置；飞行模型单独加载，内部参数保留原始单位，辅助、活动和 AI 配置按来源分别保留。' },
  era: { label: '爆反数据', noun: '爆反', files: '来源', groups: { all: '全部爆反', module: '载具爆反模块', material: '爆反材质预设' }, placeholder: '搜索所属载具、爆反型号或模块，如 T-90M、FY-4、接触…', note: '载具模块与公共材质预设分别显示；动能及聚能防护等效值来自模块配置，不同位置可能不同，不表示所有角度下的实际防护。缺少参数时显示“—”，非爆炸反应装甲不混入爆反目录。' },
};
export type Dataset = keyof typeof catalogues;
export function readDataset() { const value = new URLSearchParams(location.search).get('dataset'); return value && Object.hasOwn(catalogues, value) ? value as Dataset : 'ammunition'; }
export function entryName(entry: AmmoEntry, dataset: Dataset) {
  if (dataset !== 'era') return chineseSite ? uiText(entry.name) : entry.nameEn || uiText(entry.name);
  return entry.group === 'material' ? uiText(eraLabel(entry.type)) : `${entry.weapon} · ${uiText(moduleLabel(entry.path.slice(1).join('.')))}`;
}
/** A missile's main figures, which only its own file has: four of them, so that the cards keep their places. */
function missileSummary(raw: unknown): [string, string][] | null {
  if (!raw) return ['最大过载', '发射距离', '最大速度', '发动机工作时间'].map((label) => [label, '…']);
  const facts = missileParameters(raw as MissileBlock);
  const flight: [string, string][] = [
    ['最大过载', numberValue(facts.overload, 'G')],
    ['发射距离', numberValue(facts.range, 'km', 0.001)],
    ['最大速度', speedText(facts)],
    ['发动机工作时间', burnText(facts.burn)],
  ];
  const known = flight.filter(([, value]) => value !== '—');
  // Guided shells and bombs without a motor keep the cards of the others.
  if (known.length < 2) return null;
  return [...known, ['质量', numberValue(facts.mass, 'kg')], ['装药质量', numberValue(facts.explosive, 'kg')]]
    .filter(([, value]) => value !== '—').slice(0, 4) as [string, string][];
}
/** `raw`: the entry's block of the game file, once it is loaded. */
export function summary(entry: AmmoEntry, dataset: Dataset, raw?: unknown): [string, string][] {
  const guided = dataset === 'ammunition' && (entry.guidanceType || (raw as { operated?: boolean } | undefined)?.operated);
  const missile = guided ? missileSummary(raw) : null;
  if (missile) return missile;
  if (dataset === 'ammunition') return [
    ['口径', numberValue(entry.caliber, 'mm', 1000)],
    ['质量', numberValue(entry.mass, 'kg')],
    ['初速', entry.speed && entry.speed > 0 ? numberValue(entry.speed, 'm/s') : '—'],
    ['装药质量', numberValue(entry.explosiveMass, 'kg')],
  ];
  if (dataset === 'era') return entry.group === 'material' ? [['动能装甲品质系数', numberValue(entry.genericQuality, '')], ['聚能装甲品质系数', numberValue(entry.cumulativeQuality, '')], ['串联前级装药品质系数', numberValue(entry.tandemQuality, '')], ['聚能伤害倍率', numberValue(entry.cumulativeDamage, '')]] : [['动能防护等效参数', numberValue(entry.kineticProtection, 'mm')], ['聚能防护等效参数', numberValue(entry.cumulativeProtection, 'mm')], ['装甲厚度参数', numberValue(entry.armorThickness, 'mm')], ['生命值参数', numberValue(entry.hp, '点')]];
  return [['空载质量参数', numberValue(entry.emptyMass, 'kg')], ['发动机马力参数', numberValue(entry.enginePower, 'hp')], ['配置类型', uiText(typeLabel(entry.type))], ['飞行模型', uiText(entry.related?.length ? '可查看独立文件' : '—')]];
}

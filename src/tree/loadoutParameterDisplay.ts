import { characteristicValue, parameterValue } from './displayNames';
import type { JsonObject } from './types';

export function visibleLoadoutParameters(rows: JsonObject[]): JsonObject[] {
  const guidance = rows.find(row => row.label === 'Guidance')?.value;
  if (typeof guidance !== 'string') return rows;
  const codes = guidance.split(/\s*\+\s*/);
  return rows.filter(row => !(
    (row.label === '惯性导航' && codes.includes('IOG')) ||
    (row.label === '卫星导航' && codes.includes('GNSS'))
  ));
}

const guidanceTerms: Readonly<Record<string, string>> = {
  ARH: '主动雷达', SARH: '半主动雷达', PRH: '被动雷达',
  IOG: '惯性导航', GNSS: '卫星导航', DL: '数据链', MITL: '人在回路',
};

/** Localize after filtering so navigation checks still see the original codes. */
export function formatLoadoutParameter(label: string, value: string, chinese = true): string {
  if (chinese) {
    if (label === 'Ammunition' || label === '弹药数量')
      return value.replace(/^([\d,]+)\s+rounds?$/i, '$1 发');
    if (label === 'Guidance' || label === '制导方式') {
      return parameterValue(value).split(/\s*\+\s*/).map(term =>
        Object.hasOwn(guidanceTerms, term) ? `${guidanceTerms[term]}（${term}）` : term,
      ).join(' + ');
    }
    if (label === 'Explosive Type' || label === '炸药类型') {
      return characteristicValue(label, value, 'zh');
    }
  }
  // Only round displayed masses. Calculations keep the source values.
  if (!['Projectile Mass', 'Explosive Mass', 'TNT equivalent', '弹体质量', '装药量', 'TNT 当量'].includes(label)) return parameterValue(value);
  const match = /^([+-]?\d[\d,]*(?:\.\d+)?)\s*(kg|g|t|lb)$/i.exec(value.trim());
  if (!match) return value;
  const number = Number(match[1].replaceAll(',', ''));
  return Number.isFinite(number) ? `${Math.round(number).toLocaleString('zh-CN')} ${match[2]}` : value;
}

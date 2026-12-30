import { useEffect, useState, type ReactNode } from 'react';
import { uiText } from '../shared/site-language';
import { readJson } from './data';
import { Cost, GoldenEagles } from './storePrices';
import type { Mode } from './types';

type EconomyMode = 'ab' | 'rb' | 'sb';
export interface Economy {
  /** Silver Lions by mode, as bought and with all modifications; a fleet has no simulator battles. */
  repair: Partial<Record<EconomyMode, [stock: number, full: number]>>;
  /** Silver Lion multiplier by mode in percent, a premium vehicle's ×2 included. */
  silver: Partial<Record<EconomyMode, number>>;
  /** Research multiplier in percent, a premium vehicle's ×2 included. */
  research: number;
  crew: number;
  expert: number;
  aceEagles: number;
  acePoints: number;
}
interface EconomyFile {
  /** What each number of a vehicle is. */
  fields: string[];
  vehicles: Record<string, (number | null)[]>;
}
const MODES: EconomyMode[] = ['ab', 'rb', 'sb'];

/** The numbers of one vehicle (tools/update-vehicle-economy.mjs), or null where the file has none or not all of them. */
export function readEconomy(file: EconomyFile, id: string): Economy | null {
  if (!Object.hasOwn(file.vehicles, id)) return null;
  const row = file.vehicles[id];
  const value = (field: string) => row[file.fields.indexOf(field)] ?? null;
  const [research, crew, expert, aceEagles, acePoints] = ['research', 'crew', 'expert', 'ace_ge', 'ace_rp'].map(value);
  if (research === null || crew === null || expert === null || aceEagles === null || acePoints === null) return null;
  const economy: Economy = { repair: {}, silver: {}, research, crew, expert, aceEagles, acePoints };
  for (const mode of MODES) {
    const stock = value(`repair_${mode}`), full = value(`repair_full_${mode}`), silver = value(`silver_${mode}`);
    if (stock === null || full === null || silver === null) continue;
    economy.repair[mode] = [stock, full];
    economy.silver[mode] = silver;
  }
  return Object.keys(economy.repair).length ? economy : null;
}

const loadEconomy = () =>
  readJson<EconomyFile>('vehicle-economy.json', (file) =>
    Array.isArray(file?.fields) && !!file.vehicles && typeof file.vehicles === 'object');

const amount = (value: number) => uiText(value.toLocaleString('zh-CN'));

/** Repair costs, reward multipliers and crew training, below the basic facts of the details card. */
export default function EconomyCard({ unitId, mode, naval }: { unitId: string; mode: Mode; naval: boolean }) {
  // Undefined while the file loads: the rows stand already, so that nothing moves. Null: no figures, no card.
  const [economy, setEconomy] = useState<Economy | null>();
  useEffect(() => {
    let alive = true;
    setEconomy(undefined);
    loadEconomy()
      .then((file) => { if (alive) setEconomy(readEconomy(file, unitId)); })
      .catch(() => { if (alive) setEconomy(null); });
    return () => { alive = false; };
  }, [unitId]);
  if (economy === null) return null;
  const modes = economy ? MODES.filter((item) => economy.repair[item]) : naval ? MODES.slice(0, 2) : MODES;
  // The ground battle ratings of aircraft belong to the same realistic and simulator battles.
  const current = mode === 'trb' ? 'rb' : mode === 'tsb' ? 'sb' : mode;
  const upgraded = !economy || modes.some((item) => economy.repair[item]![0] !== economy.repair[item]![1]);
  const byMode = (label: string, cell: (item: EconomyMode, data: Economy) => ReactNode, silver = false) => (
    <tr>
      <th scope="row">{uiText(label)}{silver && <span className="wt-cost" aria-hidden="true"><i data-currency="sl" /></span>}</th>
      {modes.map((item) => (
        <td key={item} className={item === current ? 'current' : undefined}>{economy ? cell(item, economy) : '…'}</td>
      ))}
    </tr>
  );
  const single = (label: string, cell: (data: Economy) => ReactNode) => (
    <tr>
      <th scope="row">{uiText(label)}</th>
      <td colSpan={modes.length}>{economy ? cell(economy) : '…'}</td>
    </tr>
  );
  return (
    <>
      <h3>{uiText('费用与收益')}</h3>
      <table className="detail-rows economy-table" aria-busy={!economy}>
        <thead>
          <tr>
            <td />
            {modes.map((item) => (
              <th key={item} scope="col" className={item === current ? 'current' : undefined}>{item.toUpperCase()}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {byMode(upgraded ? '维修费用（未改装）' : '维修费用', (item, data) => amount(data.repair[item]![0]), true)}
          {upgraded && byMode('维修费用（全部改装）', (item, data) => amount(data.repair[item]![1]), true)}
          {byMode('银狮倍率', (item, data) => `${amount(data.silver[item]!)}%`)}
          {byMode('研发倍率', (_item, data) => `${amount(data.research)}%`)}
          {single('乘员组培训', (data) => <Cost kind="sl" value={data.crew} />)}
          {single('专家认证', (data) => <Cost kind="sl" value={data.expert} />)}
          {single('王牌认证', (data) => (
            <span className="economy-ace"><GoldenEagles value={data.aceEagles} /> / <Cost kind="rp" value={data.acePoints} /></span>
          ))}
        </tbody>
      </table>
    </>
  );
}

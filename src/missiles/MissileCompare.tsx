import { labelRows } from '../shared/tablet';
import { uiText } from '../shared/site-language';
import { flightColor } from './comparison';
import { guidance, type Missile } from './physics';
import { burnText, missileParameters, resistances, speedText, type Resistance } from './parameters';

const names: Record<Exclude<Resistance['kind'], 'gate'>, string> = {
  band: '波段拒绝',
  none: '无 IRCCM',
  doppler: '多普勒滤波',
  noDoppler: '无多普勒滤波',
  inertial: '惯性导航',
  datalink: '数据链',
  satellite: '卫星导航',
};
const resistanceText = (item: Resistance) =>
  item.kind === 'gate' ? `${uiText('跟踪门')} ${uiText(`${item.gate}°`)} / ${uiText('视场')} ${uiText(`${item.fov}°`)}` : uiText(names[item.kind]);

const amount = (value: number | undefined, unit: string, digits = 1) =>
  value === undefined ? '—' : `${value.toLocaleString('en-US', { maximumFractionDigits: digits })} ${unit}`;

interface Props {
  missiles: Missile[];
  slots: Record<string, number>;
  /** The missile's name as the lists beside the table write it. */
  nameOf: (missile: Missile) => string;
  pointing: (id: string) => object;
}

/** The selected missiles' figures from the game files, one row each. */
export function MissileCompare({ missiles, slots, nameOf, pointing }: Props) {
  if (!missiles.length) return null;
  const rows = missiles.map((missile) => ({ missile, facts: missileParameters(missile.rocket) }));
  // The best figure of a column stands out where more is plainly better and the missiles differ.
  const best = (pick: (facts: (typeof rows)[number]['facts']) => number | undefined) => {
    const values = rows.map(({ facts }) => pick(facts)).filter((value) => value !== undefined);
    const most = Math.max(...values);
    return values.some((value) => value < most) ? most : undefined;
  };
  const most = { overload: best((f) => f.overload), range: best((f) => f.range),
    // Some cards have no Mach limit but m/s: the two are not compared.
    mach: rows.some(({ facts }) => facts.speed) ? undefined : best((f) => f.mach) };
  const cell = (text: string, top: boolean) => (top ? <b>{uiText(text)}</b> : uiText(text));
  return (
    <div className="glass telemetry missile-compare">
      <div className="panel-heading">
        <h2>{uiText('参数对比')}</h2>
      </div>
      <div className="table-scroll">
        {/* A new function each time: rows added later get their labels for the narrow layout too. */}
        <table ref={(table) => labelRows(table)}>
          <thead>
            <tr>
              <th>{uiText('导弹')}</th>
              <th>{uiText('制导方式')}</th>
              <th>{uiText('最大过载')}</th>
              <th>{uiText('最大速度')}</th>
              <th>{uiText('发射距离')}</th>
              <th>{uiText('发动机工作时间')}</th>
              <th>{uiText('质量')}</th>
              <th>{uiText('装药质量')}</th>
              <th>{uiText('近炸引信')}</th>
              <th>{uiText('抗干扰')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ missile, facts }) => (
              <tr key={missile.id} {...pointing(missile.id)}>
                <th>
                  <i style={{ background: flightColor(slots[missile.id]) }} />
                  {nameOf(missile)}
                </th>
                <td>{uiText(guidance(missile))}</td>
                <td>{cell(amount(facts.overload, 'G'), !!facts.overload && facts.overload === most.overload)}</td>
                <td>{cell(speedText(facts), !!facts.mach && facts.mach === most.mach)}</td>
                <td>{cell(amount(facts.range && facts.range / 1000, 'km'), !!facts.range && facts.range === most.range)}</td>
                <td>{uiText(burnText(facts.burn))}</td>
                <td>{uiText(amount(facts.mass, 'kg'))}</td>
                <td>{uiText(amount(facts.explosive, 'kg', 2))}</td>
                <td>{uiText(facts.fuseRadius ? amount(facts.fuseRadius, 'm') : facts.fuse ? '有' : '无')}</td>
                <td>{resistances(missile.rocket).map(resistanceText).join(' · ') || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

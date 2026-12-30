import type { ReactNode } from 'react';
import { uiText } from '../shared/site-language';
import { kindOf, sheetPower, tntOf, type DamageModel, type GameBullet } from './game';
import { ammoText as text, bracketed } from './pageText';
import { shellKindLabel, type Shell } from './sim';
import './ammoFacts.css';

const number = (value: number | undefined, digits = 2) =>
  typeof value === 'number' && Number.isFinite(value) ? String(Math.round(value * 10 ** digits) / 10 ** digits) : '—';
// uiText writes the numbers the way of the page's language.
const percent = (share: number) => uiText(Math.round(share * 100) + '%');
const mm = (value: number | string) => uiText(`${value} ${text('mm')}`);
const metres = (value: number | string) => uiText(`${value} ${text('m')}`);
const kilograms = (value: number | undefined, digits?: number) => uiText(`${number(value, digits)} ${text('kg')}`);

type Row = [label: string, value: ReactNode];
function Rows({ rows }: { rows: Row[] }) {
  const known = rows.filter(([, value]) => value != null && value !== '');
  return known.length ? <dl className="ammo-rows">{known.map(([label, value], i) => [<dt key={`k${i}`}>{label}</dt>, <dd key={`v${i}`}>{value}</dd>])}</dl> : null;
}
function Section({ title, children }: { title: string; children: ReactNode }) {
  return <div className="ammo-section"><h4>{title}</h4>{children}</div>;
}

/** The game's own parameters of the round, below the short data sheet. */
function GameData({ shell, bullet, damage, range }: { shell: Shell; bullet: GameBullet; damage: DamageModel | null; range: number }) {
  const [ricochet, slope, normalization, shatter, jetShatter] = bullet.pr;
  // Rounds that work by their blast have no penetration formula: the table shows what the blast gets through.
  const blast = kindOf(bullet) === 'he' && !bullet.hesh;
  const materials: Record<string, string> = { tungsten: text('mat_tungsten'), depletedUranium: text('mat_depletedUranium'), steel: text('mat_steel') };
  const { lo, de, cu, bk } = bullet;
  const formulas: Row[] = blast
    ? damage ? [[text('heModel'), `${text('armorPower')} ${mm(Math.round(sheetPower(bullet, 0, damage) ?? 0))} · ${text('tnt')} ${kilograms(tntOf(damage, bullet))}`]] : []
    : [
      [text('longRod'), lo && `${text('material')} ${materials[lo[0]] ?? lo[0]} · ${text('length')} ${mm(lo[1])} · ${text('density')} ${lo[2]} kg/m³ · ${text('hardness')} ${lo[3] || '—'}`],
      [text('demarre'), de && `K ${de[0]} · ${text('speedPow')} ${de[1]} · ${text('massPow')} ${de[2]} · ${text('caliberPow')} ${de[3]}`],
      [text('armorPowerTable'), bullet.ap?.map(([distance, power]) => `${metres(distance)}: ${mm(power)}`).join(' · ')],
      [text(bullet.hesh ? 'heshModel' : 'jet'), cu && `${text('armorPower')} ${mm(cu[0])} · ${text('jetDistance')} ${metres(cu[1])} · ${text('jetDamage')} ${cu[2]} · ${text('fireChance')} ${cu[3]}`],
    ];
  const nearest = shell.distances.reduce((best, distance, i) => (Math.abs(distance - range) < Math.abs(shell.distances[best] - range) ? i : best), 0);
  const angles = shell.angles ?? [0, 30, 60];
  const shatters = ([[text('shatterPreset'), shatter], [text('cumShatterPreset'), jetShatter]] as const).flatMap(([label, preset]): Row[] => {
    if (!preset) return [];
    const sections = damage?.shatters[preset]?.sections;
    if (!sections) return [[label, preset]];
    const spread = sections.map(({ a }) => `${a[0] ?? '?'}–${a[1] ?? '?'}°`).join(', ');
    return [[label, `${preset} · ${text('sections')} ${sections.length}${spread ? ` (${spread})` : ''}`]];
  });
  return <>
    <Section title={text('basic')}><Rows rows={[
      [text('bulletType'), bullet.bt],
      [text('damageCaliber'), bullet.dc != null && mm(bullet.dc) || ''],
      [text('ballisticCaliber'), bullet.bc != null && mm(bullet.bc) || ''],
      [text('damageMass'), bullet.dm != null && kilograms(bullet.dm, 3) || ''],
      [text('drag'), uiText(bullet.cx?.toString())],
      [text('fireMult'), uiText(bullet.hf?.toString())],
      [text('fuelExplMult'), uiText(bullet.he?.toString())],
      [text('blastRadius'), bullet.er && `${metres(bullet.er[0])} · ${text('blastOffset')} ${metres(bullet.er[1])}`],
      [text('ricochetPreset'), ricochet],
      [text('slopePreset'), slope],
      [text('normalizationPreset'), normalization],
      [text('shatterPreset'), shatter],
      [text('cumShatterPreset'), jetShatter],
    ]} /></Section>
    {formulas.some(([, value]) => value) && <Section title={text('penFormula')}><Rows rows={formulas} /></Section>}
    {shell.table.length > 0 && shell.distances.length > 0 && <Section title={text('penTable')}>
      <table className="ammo-table">
        <thead><tr><th>{text('distance')}</th>{angles.map((angle) => <th key={angle}>{angle}°</th>)}</tr></thead>
        <tbody>{shell.distances.map((distance, i) => {
          const row = blast && damage ? angles.map(() => sheetPower(bullet, distance, damage) ?? 0) : shell.table[i] ?? [];
          return <tr key={distance} className={i === nearest ? 'current' : undefined}><td>{metres(distance)}</td>{row.map((power, k) => <td key={k}>{Math.round(power)}</td>)}</tr>;
        })}</tbody>
      </table>
    </Section>}
    {bullet.fr && <Section title={text('fragments')}>
      <p className="ammo-line">{text('fragCount')}: {uiText(number(bullet.fr[0], 3))}</p>
      <table className="ammo-table ammo-fragments">
        <thead><tr>{(['fragAngle', 'fragShare', 'fragRadius', 'fragPen', 'fragDmg'] as const).map((key) => <th key={key}>{text(key)}</th>)}</tr></thead>
        <tbody>{bullet.fr[1].map(([from, to, share, radius, power, hurt], i) =>
          <tr key={i}><td>{from}–{to}°</td><td>{percent(share)}</td><td>×{radius}</td><td>×{power}</td><td>×{hurt}</td></tr>)}</tbody>
      </table>
    </Section>}
    {shatters.length > 0 && <Section title={text('shatters')}><Rows rows={shatters} /></Section>}
    {bk && <Section title={text('breaking')}><Rows rows={[
      [text('criticalSpeed'), `${bk[0]} ${text('mps')}`],
      [text('breakDistance'), metres(bk[1])],
      [text('armorRange'), mm(`${bk[2][0]}–${bk[2][1]}`)],
      [text('effectiveThickness'), text(bk[4] ? 'yes' : 'no')],
      [text('retainByArmor'), bk[3]?.map(([armor, share]) => `${mm(armor)} → ${percent(share)}`).join(' · ')],
      [text('retainByAir'), bk[5]?.map(([distance, share]) => `${metres(distance)} → ${percent(share)}`).join(' · ')],
    ]} /></Section>}
  </>;
}

/** The chosen round: a short data sheet and, folded away, all its game parameters. `power`: penetration at the range (mm). */
export function AmmoFacts({ shell, bullet, damage, power, range }: { shell: Shell; bullet?: GameBullet; damage: DamageModel | null; power?: number; range: number }) {
  const kind = shellKindLabel(shell), shown = uiText(kind);
  const named = shown.includes(`(${shell.type})`) || shown.includes(`（${shell.type}）`);
  const mass = bullet?.m ?? shell.mass, tnt = bullet && damage ? tntOf(damage, bullet) : shell.tnt;
  const effects = bullet ? [bullet.hesh && text('flagHesh'), bullet.tandem && text('flagTandem'), bullet.pd && text('flagOverpressure'),
    bullet.bk && text('flagBreakup'), bullet.fr && text('flagFragments')].filter(Boolean) : [];
  return <div className="ammo-facts">
    <dl className="shot-facts">
      <div><dt>{text('shellType')}</dt><dd>{shown}{named ? '' : bracketed(shell.type)}</dd></div>
      {shell.belt && <p className="shot-muted">{uiText('弹链按其中穿深最高的弹种，模拟单发命中。')}</p>}
      {shell.caliber ? <div><dt>{text('caliber')}</dt><dd>{mm(shell.caliber)}</dd></div> : null}
      {mass ? <div><dt>{text('mass')}</dt><dd>{kilograms(mass, 3)}</dd></div> : null}
      {shell.velocity ? <div><dt>{text('velocity')}</dt><dd>{shell.velocity} {text('mps')}</dd></div> : null}
      {bullet?.ex && <div><dt>{text('explosive')}</dt><dd>{bullet.ex[0]} · {kilograms(bullet.ex[1], 3)}</dd></div>}
      {tnt ? <div><dt>{text('tnt')}</dt><dd>{kilograms(tnt)}</dd></div> : null}
      {bullet?.fu && <div><dt>{text('fuse')}</dt><dd>{text('fuseDelay')} {metres(bullet.fu[0])} · {text('fuseTrig')} {mm(bullet.fu[1])}</dd></div>}
      <div><dt>{text('verticalPen')}</dt><dd>{power !== undefined ? `${mm(Math.round(power))} (${metres(range)})` : `${mm(shell.table[0][0])} (${metres(shell.distances[0])})`}</dd></div>
      {effects.length > 0 && <div><dt>{text('effects')}</dt><dd>{effects.join(' · ')}</dd></div>}
    </dl>
    <details className="ammo-details">
      <summary>{text('gameData')}</summary>
      {bullet ? <GameData shell={shell} bullet={bullet} damage={damage} range={range} /> : <p className="shot-muted">{text('noGameData')}</p>}
    </details>
  </div>;
}

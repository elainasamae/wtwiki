// What the game's weapon card says about a missile, read from its game file: the block itself (拆包数据) or the
// catalogue made from it (/missiles/). The rules are those of the card (tools/update-loadout-parameters.mjs).

interface Seeker {
  targetSignatureType?: string;
  fov?: number;
  gateWidth?: number;
  bandMaskToReject?: number;
}
interface RadarSeeker {
  dopplerSpeed?: { presents?: boolean };
}
/** The fields read here; a game file has many more. */
export interface MissileBlock {
  mass?: unknown;
  explosiveMass?: unknown;
  loadFactorMax?: unknown;
  rangeMax?: unknown;
  operatedDist?: unknown;
  machMax?: unknown;
  maxSpeed?: unknown;
  endSpeed?: unknown;
  guidanceType?: unknown;
  hasProximityFuse?: unknown;
  proximityFuse?: { radius?: unknown };
  motorStages?: { force: number; duration: number }[];
  guidance?: unknown;
}

export interface MissileParameters {
  /** G */
  overload?: number;
  /** Launch range of the card, or how far the operator can control it (m). */
  range?: number;
  mach?: number;
  /** m/s, where the card has no Mach limit. */
  speed?: number;
  /** Seconds of thrust, stage by stage. */
  burn: number[];
  /** kg */
  mass?: number;
  explosive?: number;
  fuse: boolean;
  /** m */
  fuseRadius?: number;
}

const positive = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined);
const block = (value: unknown) => (value && typeof value === 'object' ? (value as Record<string, unknown>) : {});
const round = (value: number) => Number(value.toFixed(2));

/** Old files count timeFire, timeFire1 …, new ones have propulsion0.impulse0.time; the catalogue has them as stages. */
function burnTimes(rocket: MissileBlock): number[] {
  if (rocket.motorStages?.length)
    return rocket.motorStages.filter((stage) => stage.force > 0 && stage.duration > 0).map((stage) => round(stage.duration));
  const fields = block(rocket);
  const old = ['', '1', '2', '3'].flatMap((n) =>
    positive(fields['force' + n]) && positive(fields['timeFire' + n]) ? [round(fields['timeFire' + n] as number)] : []);
  if (old.length) return old;
  const numbered = (from: Record<string, unknown>, name: string) =>
    Object.keys(from).filter((key) => new RegExp(`^${name}\\d+$`).test(key))
      .sort((a, b) => Number(a.slice(name.length)) - Number(b.slice(name.length))).map((key) => block(from[key]));
  return numbered(fields, 'propulsion').flatMap((part) => numbered(part, 'impulse'))
    .flatMap((impulse) => (positive(impulse.time) && positive(impulse.force) ? [round(impulse.time as number)] : []));
}

export function missileParameters(rocket: MissileBlock): MissileParameters {
  const mach = positive(rocket.machMax);
  // 2,000 m/s is the flight model's own limit on most rockets, not the speed of this one.
  const limit = positive(Array.isArray(rocket.endSpeed) ? rocket.endSpeed[0] : rocket.endSpeed);
  return {
    overload: positive(rocket.loadFactorMax),
    range: positive(rocket.rangeMax) ?? positive(rocket.operatedDist),
    mach,
    speed: mach ? undefined : positive(rocket.maxSpeed) ?? (limit && limit < 2000 ? limit : undefined),
    burn: burnTimes(rocket),
    mass: positive(rocket.mass),
    explosive: positive(rocket.explosiveMass),
    fuse: rocket.hasProximityFuse === true,
    fuseRadius: rocket.hasProximityFuse === true ? positive(rocket.proximityFuse?.radius) : undefined,
  };
}

/** "6.7 s (1.4 s + 5.3 s)" */
export function burnText(burn: number[]) {
  if (!burn.length) return '—';
  const total = `${round(burn.reduce((sum, time) => sum + time, 0)).toLocaleString('en-US')} s`;
  return burn.length > 1 ? `${total} (${burn.map((time) => `${time} s`).join(' + ')})` : total;
}

/** Top speed as the card has it. */
export const speedText = ({ mach, speed }: MissileParameters) =>
  mach ? `Mach ${mach}` : speed ? `${Math.round(speed).toLocaleString('en-US')} m/s` : '—';

export type Resistance =
  | { kind: 'gate'; gate: number; fov: number }
  | { kind: 'band' | 'none' | 'doppler' | 'noDoppler' | 'inertial' | 'datalink' | 'satellite' };

/**
 * What the seeker has against countermeasures. Heat seekers: the game's own IRCCM test (a tracking gate narrower than the
 * field of view, or a band it rejects). Radar seekers: a Doppler filter, which chaff that has slowed down does not pass.
 * Any seeker: what keeps the missile on its way after the target is lost.
 */
export function resistances(rocket: MissileBlock): Resistance[] {
  const guidance = block(rocket.guidance), out: Resistance[] = [];
  const optical = guidance.opticalSeeker as Seeker | undefined, radar = guidance.radarSeeker as RadarSeeker | undefined;
  if (rocket.guidanceType === 'optical' && optical) {
    const { gateWidth, fov } = optical;
    const gate = positive(gateWidth) && positive(fov) && gateWidth! < fov!;
    if (gate) out.push({ kind: 'gate', gate: gateWidth!, fov: fov! });
    if (positive(optical.bandMaskToReject)) out.push({ kind: 'band' });
    // A television seeker sees no heat, so the question does not arise.
    if (!out.length && optical.targetSignatureType !== 'optic') out.push({ kind: 'none' });
  }
  // Seekers against ground targets and radars have no such filter and no use for one.
  if (rocket.guidanceType === 'radar' && radar && 'groundVehiclesAsTarget' in radar === false)
    out.push({ kind: radar.dopplerSpeed?.presents ? 'doppler' : 'noDoppler' });
  const inertial = block(guidance.inertialGuidance);
  if (guidance.inertialNavigation === true || (Array.isArray(guidance.inertialNavigation) && guidance.inertialNavigation.includes(true)))
    out.push({ kind: 'inertial' });
  if (inertial.datalink === true) out.push({ kind: 'datalink' });
  if (inertial.gnss === true || inertial.inertialNavigationDriftSpeed === 0 || guidance.inertialNavigationDriftSpeed === 0)
    out.push({ kind: 'satellite' });
  return out;
}

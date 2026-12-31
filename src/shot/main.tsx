import { uiText } from '../shared/site-language';
import { StrictMode, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { renderSite } from '../shared/render-site';
import { Eye, EyeOff, Play, RotateCcw, Repeat, ShieldCheck } from 'lucide-react';
import { SiteHeader } from '../shared/SiteHeader';
import { useVehicleNames } from '../shared/vehicle-display-names';
import { AmmoFacts } from './AmmoFacts';
import { buildModel, defaultSlopes, ZONE_LABELS, type Target, type Vec3, type Zone } from './model';
import { GroundInspection, GroundViewModes } from './GroundInspection';
import { projectileKey, projectilePreview } from './projectileArt';
import projectileSheet from './projectile-sprites.webp';
import { readGroundView, saveGroundView } from './ground-view';
import { SHOT_DATA, useGroundModelFiles } from './groundModelFiles';
import { bracketed, partText, shotText } from './pageText';
import { shellKindLabel, simulate, simulateMany, type Shell, type ShotResult, type Statistics } from './sim';
import { analyzeShot, isBarrel, prepareTarget, simulateGame, simulateGameMany } from './engine';
import { sheetPower, type DamageModel, type GameBullet } from './game';
import { ShotScene, type CameraView, type ShotSceneHandle } from './ShotScene';
import { GroundVehiclePicker } from './VehiclePicker';
import { DEFAULT_ATTACKER, DEFAULT_TARGET, resolveVehicle } from '../../config/shot-defaults';
import { GaragePage } from './GaragePage';
import './styles.css';

interface Attacker { id: string; name: string; type?: string; rank?: number; weapon: string; shells: Shell[] }
const VIEWS: [CameraView, string][] = [['oblique', '斜侧'], ['front', '正面'], ['side', '侧面'], ['rear', '后方'], ['top', '俯视']];
const STATE_LABELS = { ok: '完好', damaged: '受损', destroyed: '摧毁' } as const;
const OUTCOME_LABELS = { miss: '未命中', ricochet: '跳弹', noPen: '未击穿', pen: '击穿' } as const;
/** The verdict in one line; fire and fuel are added to it and translated apart. */
const summaryText = (text: string) => text.split(/(?=，(?:油箱爆炸|车辆起火)$|，油箱爆炸(?=，车辆起火$))/).map((piece) => uiText(piece)).join('');

function ShotPage({ switcher }: { switcher: ReactNode }) {
  const vehicleNames = useVehicleNames();
  const params = new URLSearchParams(location.search);
  const [groundView, setGroundView] = useState(readGroundView);
  useEffect(() => saveGroundView(groundView), [groundView]);
  const [targets, setTargets] = useState<(Target & { dm?: string })[]>([]);
  const [attackers, setAttackers] = useState<Attacker[]>([]);
  // The game's damage-model tables and every round's own parameters.
  const [damageModel, setDamageModel] = useState<DamageModel | null>(null);
  const [bullets, setBullets] = useState<Record<string, GameBullet>>({});
  const [error, setError] = useState('');
  const [attackerId, setAttackerId] = useState(params.get('a') ?? '');
  const [shellName, setShellName] = useState(params.get('s') ?? '');
  const [targetId, setTargetId] = useState(params.get('t') ?? '');
  const [range, setRange] = useState(() => {
    const requested = Number(params.get('r'));
    return Number.isFinite(requested) && requested > 0
      ? Math.max(10, Math.min(2500, Math.round(requested / 10) * 10)) : 1000;
  });
  const [substituted, setSubstituted] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [overlay, setOverlay] = useState(false);
  const [xray, setXray] = useState(false);
  const [rawResult, setResult] = useState<ShotResult | null>(null);
  const [stats, setStats] = useState<Statistics | null>(null);
  const [hover, setHover] = useState<Zone | null>(null);
  const lastShot = useRef<{ origin: Vec3; direction: Vec3 } | null>(null);
  const seed = useRef(1);
  const scene = useRef<ShotSceneHandle>(null);

  useEffect(() => {
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(30000)]);
    setError('');
    Promise.all([SHOT_DATA + '/targets.json', SHOT_DATA + '/attackers.json'].map((url) => fetch(url, { signal }).then((r) => { if (!r.ok) throw Error('模拟数据加载失败'); return r.json(); })))
      .then(([t, a]) => {
        const targetList: Target[] = t.targets, attackerList: Attacker[] = a.attackers;
        if (controller.signal.aborted) return;
        if (!targetList.length || !attackerList.length ||
          targetList.some(t => !t.id || !t.name || !t.armor || !t.era ||
            !Array.isArray(t.crew) || t.crew.some(role => typeof role !== 'string')) ||
          attackerList.some(a => !a.id || !a.name || !a.shells?.length ||
            a.shells.some(s => !s.table?.[0]?.length || !s.distances?.length))) throw Error();
        setTargets(targetList); setAttackers(attackerList); setBullets(a.bullets ?? {});
        const target = resolveVehicle(targetList, targetId, DEFAULT_TARGET);
        const attacker = resolveVehicle(attackerList, attackerId, DEFAULT_ATTACKER);
        setTargetId(target.id);
        setAttackerId(attacker.id);
        setSubstituted(target.substituted || attacker.substituted);
      })
      .catch(() => { if (!controller.signal.aborted) setError('模拟数据加载失败'); });
    fetch(SHOT_DATA + '/damage-model.json', { signal }).then((r) => (r.ok ? r.json() : null))
      .then(data => { if (!controller.signal.aborted && data?.classes) setDamageModel(data); }).catch(() => undefined);
    return () => controller.abort();
  }, [attempt]);
  const attacker = attackers.find((a) => a.id === attackerId);
  // Default to the most armour-piercing kinetic round, as players usually would.
  const preferred = ['apfsds', 'apds', 'apcr', 'ap', 'aphe', 'heat', 'hesh', 'he'];
  const shell = attacker?.shells.find((s) => s.name === shellName) ?? [...(attacker?.shells ?? [])].sort((a, b) => preferred.indexOf(a.family) - preferred.indexOf(b.family))[0];
  const target = targets.find((t) => t.id === targetId);
  // Geometry measured from the game's damage model, and the model's mesh, loaded per target.
  const modelFiles = useGroundModelFiles(target?.id ?? '', target?.dm);
  // Without its measured layout a vehicle keeps the schematic model.
  const geometry = modelFiles.files?.data && modelFiles.files;
  const measured = geometry?.data, damageMesh = geometry?.mesh, vehicleDoc = geometry?.doc;
  // Plate angles: measured from the damage model once it loads, an estimate until then (not adjustable).
  const slope = target ? defaultSlopes(target, measured) : { upper: 0, lower: 0 };
  const model = useMemo(() => (target ? buildModel(target, slope, measured, damageMesh) : null), [target, slope.upper, slope.lower, measured, damageMesh]);
  // The game's damage model of the target, ready for ray tracing (needs its mesh and its file).
  const gameTarget = useMemo(() => (model?.mesh && vehicleDoc && damageModel ? prepareTarget(model, vehicleDoc, damageModel) : null), [model, vehicleDoc, damageModel]);
  const bullet = shell?.bullet ? bullets[shell.bullet] : undefined;
  const gameShot = useMemo(() => (gameTarget && model && damageModel && shell && bullet ? { target: gameTarget, model, damage: damageModel, shell, bullet } : null),
    [gameTarget, model, damageModel, shell, bullet]);
  const analyze = useMemo(() => (gameShot ? (origin: Vec3, direction: Vec3) => analyzeShot(gameShot, range, origin, direction) : undefined), [gameShot, range]);
  const powerAtRange = shell && bullet && damageModel ? sheetPower(bullet, range, damageModel) : undefined;
  // A result belongs to the model it was fired at; drop it for the render after the model changes.
  const result = rawResult && model && model.modules.every((m) => rawResult.modules[m.id]) ? rawResult : null;

  // Not at every step of the range slider: Safari allows 100 changes of the address in 30 seconds and then throws,
  // which would take the whole page down.
  useEffect(() => {
    const timer = setTimeout(() => {
      const url = new URL(location.href);
      const set = (key: string, value?: string) => { if (value) url.searchParams.set(key, value); else url.searchParams.delete(key); };
      // Keep the requested round in the URL while the catalogue is loading or being retried.
      if (attacker && target) {
        set('a', attackerId); set('s', shell?.name); set('t', targetId);
      }
      set('r', String(range));
      history.replaceState(history.state, '', url);
    }, 250);
    return () => clearTimeout(timer);
  }, [attacker, attackerId, shell, target, targetId, range]);
  // A new matchup invalidates the previous result.
  useEffect(() => { setResult(null); setStats(null); lastShot.current = null; }, [attackerId, shell, targetId, range, model]);

  // A measured target fires on its damage model only once that has loaded (a shot before would be dropped
  // when the model switches).
  const loadingModel = !!target && modelFiles.index.has(target.id) && !modelFiles.files;
  function clear() {
    setResult(null);
    setStats(null);
    lastShot.current = null;
    setHover(null);
    setXray(false);
  }
  function chooseTarget(id: string) {
    if (id === targetId) return;
    clear();
    setSubstituted(false);
    setTargetId(id);
  }
  function fire(origin: Vec3, direction: Vec3) {
    if (!model || !target || !shell || loadingModel) return;
    lastShot.current = { origin, direction };
    seed.current += 1;
    setResult(gameShot ? simulateGame(gameShot, range, origin, direction, seed.current) : simulate(model, target, shell, range, origin, direction, seed.current));
    setStats(null);
    // A shot is watched through the armour.
    setXray(true);
  }
  function repeat() {
    if (!model || !target || !shell || !lastShot.current) return;
    setStats(gameShot ? simulateGameMany(gameShot, range, lastShot.current.origin, lastShot.current.direction, 100, seed.current * 101)
      : simulateMany(model, target, shell, range, lastShot.current.origin, lastShot.current.direction, 100, seed.current * 101));
  }

  const crew = model?.modules.filter((m) => m.kind === 'crew') ?? [];
  const damaged = model?.modules.filter((m) => m.kind !== 'crew' && result && result.modules[m.id].state !== 'ok') ?? [];
  const hoverArmor = hover && target?.armor[hover];
  const zones = Object.keys(ZONE_LABELS) as Zone[];
  const hint = hover && analyze && overlay
    ? `${ZONE_LABELS[hover]}${target?.era[hover] ? ' · 有爆炸反应装甲' : ''} · 准星颜色即这一枪能否击穿，旁边为视线上的等效装甲与穿深`
    : hover && hoverArmor
      ? `${ZONE_LABELS[hover]}：动能等效 ${hoverArmor.k} 毫米 · 化学能等效 ${hoverArmor.c} 毫米${target?.era[hover] ? ' · 有爆炸反应装甲' : ''}`
      : analyze && overlay && result ? '清除结果后恢复保护分析着色；在装甲上单击即从当前视角再次开火'
        : '左键拖动旋转，按住右键拖动平移，滚轮缩放。点击车体开火。';
  return (
    <div className="shot-page">
      <SiteHeader current="/models/" />
      <main className="shot-main">
        <div className="shot-heading">
          <span className="shot-eyebrow">VEHICLE MODELS</span>
          <h1>{uiText("载具模型")}</h1>
          {switcher}
          <GroundViewModes value={groundView} onChange={setGroundView} />
        </div>
        {substituted && <p role="status" className="shot-muted">{uiText('原载具不可用，已改用其他载具。')}</p>}
        {error ? <div role="alert" className="shot-empty">{uiText(error)}<button onClick={() => setAttempt(n => n + 1)}>{uiText("重试")}</button></div> : groundView !== 'exterior' && target ? (
          <GroundInspection key={target.id} mode={groundView} source={modelFiles} armorClasses={damageModel?.classes}
            id={target.id} name={vehicleNames.label(target.id, target.name)}
            picker={<GroundVehiclePicker side="target" items={targets} value={targetId} onChange={chooseTarget} />} />
        ) : !model || !target || !attacker ? <div role="status" className="shot-empty">{uiText("正在加载模拟数据…")}</div> : (
          <div className="shot-layout">
            <section className="shot-panel shot-controls" aria-label={uiText("射击设置")}>
              <h2>{uiText("攻击方")}</h2>
              <GroundVehiclePicker side="attacker" items={attackers} value={attackerId} onChange={(id) => {
                if (id === attackerId) return;
                clear();
                setSubstituted(false);
                setAttackerId(id);
                setShellName('');
              }} />
              <label className="shot-field"><span style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', minHeight: 24 }}>
                <span>{uiText("弹药")}</span>{shell && <i {...projectilePreview(shell, projectileSheet)} />}
              </span>
                <select value={shell?.name} onChange={(event) => setShellName(event.target.value)}>
                  {attacker.shells.map((s) => <option key={s.name} value={s.name}>{uiText(s.belt ? (s.name === 'Default' ? '默认弹链' : `${s.name}（弹链）`) : s.name)} · {uiText(shellKindLabel(s))}</option>)}
                </select>
              </label>
              {shell && <AmmoFacts shell={shell} bullet={bullet} damage={damageModel} power={powerAtRange} range={range} />}
              <label className="shot-field"><span>{uiText("射击距离 ")}<b>{range}{uiText(" 米")}</b></span>
                <input type="range" min={10} max={2500} step={10} value={range} onChange={(event) => setRange(Number(event.target.value))} />
              </label>
              <h2>{uiText("目标")}</h2>
              <GroundVehiclePicker side="target" items={targets} value={targetId} onChange={chooseTarget} />
              {loadingModel && <p className="shot-muted" role="status">{uiText("正在加载游戏损伤模型…")}</p>}
            </section>

            <section className="shot-stage" aria-label={uiText("三维示意模型")}>
              <div className="shot-toolbar">
                <div className="shot-views">{VIEWS.map(([v, label]) => <button key={v} onClick={() => scene.current?.view(v)}>{uiText(label)}</button>)}</div>
                {analyze && <button aria-pressed={overlay} onClick={() => setOverlay((shown) => !shown)}><ShieldCheck size={15} />{uiText("保护分析")}</button>}
                <button aria-pressed={xray} onClick={() => setXray((shown) => !shown)}>{xray ? <EyeOff size={15} /> : <Eye size={15} />}{uiText(xray ? '外观' : '透视')}</button>
                {result && result.outcome !== 'miss' && <button onClick={() => scene.current?.replay()}><Play size={15} />{uiText("重播")}</button>}
                {result && <button onClick={() => { setResult(null); setStats(null); }}><RotateCcw size={15} />{uiText("清除")}</button>}
              </div>
              <ShotScene ref={scene} vehicleId={target.id} model={model} result={result} xray={xray} onShoot={fire} onHover={setHover}
                analyze={overlay ? analyze : undefined} overlay={overlay} ammo={shell?.family} caliber={shell?.caliber} shellType={shell?.type} bullet={projectileKey(shell)} />
              <div className="shot-hint">{uiText(hint)}</div>
              <ul className="shot-legend">
                {analyze && <><li><i className="lg-effective" />{uiText("可击穿")}</li><li><i className="lg-chance" />{uiText("可能击穿")}</li><li><i className="lg-ineffective" />{uiText("无法击穿")}</li></>}
                <li><i className="lg-shell" style={{ width: 8, height: 15, borderRadius: '50% 50% 2px 2px / 62% 62% 2px 2px', background: 'linear-gradient(#ffd24a 0 64%,#c9812f 64% 100%)', verticalAlign: '-3px' }} />{uiText("发射弹药")}</li>
                <li><i className="lg-aim" />{uiText("原弹道（被爆反偏转）")}</li><li><i className="lg-spall" />{uiText("装甲破片")}</li><li><i className="lg-jet" />{uiText("金属射流")}</li>
                <li><i className="lg-frag" />{uiText("弹体破片")}</li><li><i className="lg-pressure" />{uiText("超压")}</li><li><i className="lg-crew" />{uiText("乘员")}</li>
                <li><i className="lg-ammo" />{uiText("弹药")}</li><li><i className="lg-fuel" />{uiText("燃油")}</li>
                {model.mesh?.some(({ part }) => part.l) && <li><i className="lg-liner" />{uiText("防崩落内衬")}</li>}
                <li><i className="lg-dmg" />{uiText("受损")}</li><li><i className="lg-dead" />{uiText("摧毁 / 阵亡")}</li>
              </ul>
            </section>

            <section className="shot-panel shot-result" aria-label={uiText("模拟结果")} aria-live="polite">
              <h2>{uiText("模拟结果")}</h2>
              {!result ? <p className="shot-muted">{shotText('noShot')}</p> : <>
                <div className={`shot-verdict v-${result.outcome === 'pen' ? result.verdict : result.outcome}`}>
                  <b>{uiText(OUTCOME_LABELS[result.outcome])}</b><span>{summaryText(result.summary)}</span>
                </div>
                {result.hit && <dl className="shot-facts">
                  <div><dt>{uiText("命中部位")}</dt><dd>{uiText(isBarrel(result.hit.plate) ? '炮管' : ZONE_LABELS[result.hit.zone])}</dd></div>
                  <div><dt>{uiText("入射角")}</dt><dd>{uiText(`${result.hit.angle.toFixed(1)}°`)}</dd></div>
                  <div><dt>{uiText(result.game ? '外层等效装甲' : result.hit.measured ? '实测视线装甲' : '等效装甲')}</dt><dd>{Math.round(result.hit.armor)}{uiText(" 毫米")}{uiText(result.hit.era ? `（含爆反 ${Math.round(result.hit.era.value)}${result.hit.era.deflection ? `，弹芯偏转 ${result.hit.era.deflection.toFixed(0)}°` : ''}）` : '')}{uiText(!result.hit.measured && target.armor[result.hit.zone]?.volumetric ? '（可能偏低）' : '')}</dd></div>
                  <div><dt>{uiText(result.game ? '穿深' : result.hit.measured ? '该方向视线穿深' : '该角度穿深')}</dt><dd>{Math.round(result.hit.pen)}{uiText(" 毫米")}{result.hit.base && Math.round(result.hit.base) !== Math.round(result.hit.pen) ? uiText(bracketed(`${Math.round(result.hit.base)} ±${Math.round((result.hit.disp ?? 0.05) * 100)}%`)) : ''}</dd></div>
                  <div><dt>{uiText("余量")}</dt><dd className={result.hit.margin >= 0 ? 'pos' : 'neg'}>{result.hit.margin >= 0 ? '+' : ''}{Math.round(result.hit.margin)}{uiText(" 毫米")}</dd></div>
                </dl>}
                <h3>{uiText("乘员")}</h3>
                <ul className="shot-states">{crew.map((m) => { const s = result.modules[m.id].state; return <li key={m.id} className={`s-${s}`}><span>{uiText(m.label)}</span><b>{uiText(s === 'destroyed' ? '阵亡' : s === 'damaged' ? '负伤' : '完好')}</b></li>; })}</ul>
                {(damaged.length > 0 || !!result.extra?.length) && <><h3>{uiText("受损模块")}</h3><ul className="shot-states">
                  {damaged.map((m) => { const r = result.modules[m.id]; return <li key={m.id} className={`s-${r.state}`}><span>{partText(m.label)}</span><b>{uiText(r.detonated ? '殉爆' : r.fire ? '起火' : STATE_LABELS[r.state])}</b></li>; })}
                  {result.extra?.map((m) => <li key={m.id} className={`s-${m.state}`}><span>{partText(m.label)}</span><b>{uiText(m.fire ? '起火' : STATE_LABELS[m.state])}</b></li>)}
                </ul></>}
                <h3>{uiText("过程")}</h3>
                <ol className="shot-log">{result.log.map((line, i) => <li key={i}>{uiText(line)}</li>)}</ol>
                <button className="shot-repeat" onClick={repeat}><Repeat size={15} />{uiText("同一射击重复模拟 100 次")}</button>
                {stats && <dl className="shot-facts shot-stats">
                  <div><dt>{uiText("击穿")}</dt><dd>{stats.pen}%</dd></div><div><dt>{uiText("跳弹")}</dt><dd>{stats.ricochet}%</dd></div>
                  <div><dt>{uiText("弹药殉爆摧毁")}</dt><dd>{stats.destroyed}%</dd></div><div><dt>{uiText("失去战斗力")}</dt><dd>{stats.knockedOut}%</dd></div>
                  <div><dt>{uiText("起火")}</dt><dd>{stats.fire}%</dd></div><div><dt>{uiText("平均阵亡")}</dt><dd>{uiText((stats.crewKilled / stats.runs).toFixed(2))}{uiText(" 人")}</dd></div>
                  {crew.map((m) => <div key={m.id}><dt>{uiText(`${m.label}阵亡`)}</dt><dd>{stats.crew[m.id] ?? 0}%</dd></div>)}
                </dl>}
              </>}
              <details className="shot-armor">
                <summary>{vehicleNames.label(target.id, target.name)}{uiText(" 装甲数据")}</summary>
                {measured && <>
                  <p className="shot-muted">{uiText("游戏损伤模型实测（视线厚度，毫米）。典型为该部位中位数，弱点 / 强区为 20% / 80% 分位。")}</p>
                  <table><thead><tr><th>{uiText("部位")}</th><th>{uiText("典型")}</th><th>{uiText("弱点")}</th><th>{uiText("强区")}</th><th>{uiText("化学能")}</th></tr></thead>
                    <tbody>{zones.filter((z) => measured.zones[z]).map((z) => { const a = measured.zones[z]!; return <tr key={z}><td>{uiText(ZONE_LABELS[z])}{target.era[z] ? ' *' : ''}</td><td>{a.k}</td><td>{a.kWeak}</td><td>{a.kStrong}</td><td>{a.c}</td></tr>; })}</tbody>
                  </table>
                  <p className="shot-muted">{uiText("以下为游戏文件中各部位的标称数据：")}</p>
                </>}
                <table><thead><tr><th>{uiText("部位")}</th><th>{uiText("动能")}</th><th>{uiText("化学能")}</th><th>{uiText("来源部件")}</th></tr></thead>
                  <tbody>{zones.filter((z) => target.armor[z]).map((z) => { const a = target.armor[z]!; return <tr key={z}><td>{uiText(ZONE_LABELS[z])}{target.era[z] ? ' *' : ''}{uiText(a.est ? '（估）' : '')}{uiText(a.volumetric ? '（偏低）' : '')}</td><td>{a.k}</td><td>{a.c}</td><td><code>{a.layers.map((l) => `${l.part} ${l.t}×${l.kq}`).join(' + ')}</code></td></tr>; })}</tbody>
                </table>
                {Object.keys(target.era).length > 0 && <p className="shot-muted">{uiText(model.era ? '* 带爆炸反应装甲：弹道穿过哪块爆反，就按该块在游戏文件中的等效值增加防护；重型爆反会使尾翼稳定脱壳穿甲弹的弹芯偏转。' : '* 带爆炸反应装甲，命中时有 80% 概率触发额外防护。')}</p>}
                {target.estimated && <p className="shot-muted">{uiText("（估）：游戏文件未给出该部位厚度，按相邻部位推算。")}</p>}
                {!measured && Object.values(target.armor).some((a) => a?.volumetric) && <p className="shot-muted">{uiText("（偏低）：该部位在游戏中是体积装甲，厚度按实车三维外形计算，游戏文件中的数值只是默认值，此处结果可能偏低。")}</p>}
              </details>
            </section>
          </div>
        )}
      </main>
    </div>
  );
}
renderSite(<StrictMode><GaragePage Ground={ShotPage} header={<SiteHeader current="/models/" />} /></StrictMode>);

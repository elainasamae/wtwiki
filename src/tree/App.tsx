import { VehicleDirectoryLinks } from '../shared/VehicleDirectoryLinks';
import { accepts, ratings, translate } from '../shared/player-tools';
import { battleRatingLabel } from './battleRatings';
import '../shared/player-tools.css';
import { reviewLabel, watchExpandedTree } from '../shared/desktop-review';
import { vehicleMatcher } from '../shared/nicknames';
import { revealMatch } from '../shared/tablet';
import { chineseVehicleNames, siteLanguage, uiText } from '../shared/site-language';
import { SiteHeader } from '../shared/SiteHeader';
import { replayCountries } from '../replays/countries';
import {
  Anchor,
  CircleCheckBig,
  Download,
  Helicopter,
  Minus,
  Plane,
  Plus,
  RotateCcw,
  Route,
  Search,
  Shield,
  Ship,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { registerResearchTool } from './webmcp';
import './compact-search.css';
import { followTreeAddress, writeTreeAddress } from './detail-history';
import { useScrollHint } from './useScrollHint';
import { findVehicle, formatNumber, loadCountries, loadNames, loadTree, vehicleName } from './data';
import { canResearch, planResearch } from './planner';
import { usePlan, type Plan } from './savedPlans';
import { useOwned, withPrerequisites } from './ownedVehicles';
import { availableModes, modeLabel, modes, normalizeMode } from './modes';
import { download, renderTreeImage } from './exportImage';
import { silverTotal } from './sales';
import { Was } from './storePrices';
import TechTree from './TechTree';
import FoundElsewhere, { type FoundVehicle } from './FoundElsewhere';
import { countText } from './count-text';
import MobileTreeControls from './MobileTreeControls';
import './mobileTree.css';
import { Tank } from './TankIcon';
import { useTreeZoom, MIN_TREE_ZOOM, MAX_TREE_ZOOM } from './useTreeZoom';
import VehicleDetails from './VehicleDetails';
import {
  isNaval,
  type CountriesIndex,
  type Country,
  type Mode,
  type NameIndex,
  type TreeData,
  type Vehicle,
  type VehicleType,
} from './types';

const types = [
  { code: 'ground', label: '陆军', icon: Tank },
  { code: 'aviation', label: '空军', icon: Plane },
  { code: 'helicopter', label: '直升机', icon: Helicopter },
  { code: 'ship', label: '蓝水舰队', icon: Ship },
  { code: 'boat', label: '近海舰队', icon: Anchor },
] as const;
// Nations list their trees in countries.json; one without a fleet has no naval tree files.
const hasTree = (country: Country | undefined, type: VehicleType) =>
  !country?.types || type in country.types;
function readSettings(): { country: string; type: VehicleType; mode: Mode } {
  try {
    const value = JSON.parse(localStorage.getItem('wt-settings') || '{}');
    const type = types.some((type) => type.code === value.type) ? value.type : 'ground';
    return {
      country: typeof value.country === 'string' && Object.hasOwn(replayCountries, value.country) ? value.country : 'usa',
      type,
      mode: normalizeMode(modes.some((mode) => mode.code === value.mode) ? value.mode : 'rb', type),
    };
  } catch {
    return { country: 'usa', type: 'ground', mode: 'rb' };
  }
}
const entryParams = new URLSearchParams(location.search);
const entryCountry = entryParams.get('country');
const entryVehicle = entryParams.get('vehicle')?.trim();
const entryType = types.find(t => t.code === entryParams.get('type'))?.code;
const linkedTree = entryCountry && Object.hasOwn(replayCountries, entryCountry) && entryType;
const entryMode = modes.find((mode) => mode.code === entryParams.get('mode'))?.code ?? 'rb';
/** What the page says when it cannot open what the link names. */
const UNKNOWN_VEHICLE = '没有找到链接里的载具，已打开科技树。';
const UNKNOWN_TREE = '没有找到链接里的国家或兵种，已打开科技树。';
const unknownTree =
  (entryCountry !== null && !Object.hasOwn(replayCountries, entryCountry)) ||
  (entryParams.has('type') && !entryType);
const initial = linkedTree
  ? { country: entryCountry, type: entryType, mode: normalizeMode(entryMode, entryType) }
  : readSettings();
/** Quick research plans at most this many targets together. */
const MAX_ROUTE_TARGETS = 5;
/** How long an emptied plan can be brought back (ms). */
const UNDO_TIME = 10_000;
export default function App() {
  const [index, setIndex] = useState<CountriesIndex | null>(null);
  const [names, setNames] = useState<NameIndex | null>(null);
  const [countryCode, setCountryCode] = useState(initial.country);
  const [type, setType] = useState<VehicleType>(initial.type);
  const [mode, setMode] = useState<Mode>(initial.mode);
  const chinese = chineseVehicleNames();
  const [tree, setTree] = useState<TreeData | null>(null);
  const [loading, setLoading] = useState(true);
  const [indexError, setIndexError] = useState(false);
  const [treeError, setTreeError] = useState(false);
  const error = indexError || treeError;
  const [retry, setRetry] = useState(0);
  const [expanded, setExpanded] = useState(new Set<string>());
  const [query, setQuery] = useState('');
  const [brFilter, setBrFilter] = useState('');
  const [rank, setRank] = useState('all');
  const [zoom, setZoom] = useState(1);
  const [detail, setDetail] = useState<Vehicle | null>(null);
  const linkedVehicle = useRef(linkedTree && entryVehicle ? entryVehicle : null);
  /** The vehicle of a link that is not in the opened tree, or came without one: looked for in all the others. */
  const [strayVehicle, setStrayVehicle] = useState(linkedTree ? null : entryVehicle || null);
  const [goal, setGoal] = useState<FoundVehicle | null>(null);
  const [notice, setNotice] = useState(entryVehicle === '' ? UNKNOWN_VEHICLE : unknownTree ? UNKNOWN_TREE : '');
  // Resolving a link is not a change to the visitor's preferred branch. A manual choice supersedes pending lookups.
  const preserveSettings = useRef(!!linkedTree || !!entryVehicle);
  function chooseTree() {
    preserveSettings.current = false;
    linkedVehicle.current = null;
    setStrayVehicle(null);
    setGoal(null);
  }
  const [quickPlanOpen, setQuickPlanOpen] = useState(false);
  const [targetId, setTargetId] = useState('');
  const [targetQuery, setTargetQuery] = useState('');
  const planKey = `${countryCode}/${type}`;
  const activeTree =
    tree?.country_code === countryCode && tree.vehicle_type === type && !loading ? tree : null;
  const [plan, updatePlan] = usePlan(planKey, activeTree);
  const { route: plannedRoute, goals: targetIds } = plan;
  const [owned, changeOwned] = useOwned(planKey);
  /** A click on a card marks the vehicle as owned instead of planning it. */
  const [marking, setMarking] = useState(false);
  // Another tab may have marked a vehicle that is still planned here.
  const selected = useMemo(() => new Set([...plan.selected].filter((id) => !owned.has(id))), [plan.selected, owned]);
  const setTargetIds = (change: (ids: string[]) => string[]) =>
    updatePlan((previous) => ({ ...previous, goals: change(previous.goals) }));
  /** The plan the bin has just emptied. */
  const [cleared, setCleared] = useState<{ tree: string; plan: Plan; at: number } | null>(null);
  useEffect(() => {
    if (!cleared) return;
    const timer = setTimeout(() => setCleared(null), UNDO_TIME);
    return () => clearTimeout(timer);
  }, [cleared]);
  const viewport = useRef<HTMLDivElement>(null);
  const searchField = useRef<HTMLInputElement>(null);
  const flags = useRef<HTMLElement>(null);
  const planTrigger = useRef<HTMLButtonElement>(null);
  const planPanel = useRef<HTMLElement>(null);
  const planBar = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const bar = planBar.current;
    const main = bar?.closest<HTMLElement>('.main');
    if (!bar || !main) return;
    const measure = () => main.style.setProperty('--wt-dock-h', `${Math.ceil(bar.getBoundingClientRect().height)}px`);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(bar);
    return () => {
      observer.disconnect();
      main.style.removeProperty('--wt-dock-h');
    };
  }, []);
  /** How far the open quick research panel covers the tree, so its last rows can scroll above it. */
  const [planOverlap, setPlanOverlap] = useState(0);
  useEffect(() => {
    const panel = planPanel.current,
      view = viewport.current;
    if (!quickPlanOpen || !panel || !view) {
      setPlanOverlap(0);
      return;
    }
    const measure = () => {
      const covered = view.getBoundingClientRect().bottom - panel.getBoundingClientRect().top;
      setPlanOverlap(covered > 0 ? Math.ceil(covered) + 16 : 0);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(panel);
    observer.observe(view);
    window.addEventListener('resize', measure);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [quickPlanOpen]);
  const zoomAtCenter = useTreeZoom(viewport, zoom, setZoom);
  useScrollHint(flags, index);
  // On narrow screens the flag row scrolls; keep the selected nation in view.
  useEffect(() => {
    const list = flags.current;
    const active = list?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (list && active) list.scrollLeft = active.offsetLeft - (list.clientWidth - active.offsetWidth) / 2;
  }, [countryCode, index]);

  useEffect(() => {
    let alive = true;
    setIndexError(false);
    Promise.all([loadCountries(), loadNames()])
      .then(([countries, translations]) => {
        if (alive) {
          setIndex(countries);
          setNames(translations);
        }
      })
      .catch(() => {
        if (alive) setIndexError(true);
      });
    return () => {
      alive = false;
    };
  }, [retry]);
  useEffect(() => {
    let alive = true;
    setLoading(true);
    setTreeError(false);
    setDetail(null);
    setExpanded(new Set());
    setQuery('');
    setRank('all'); setBrFilter('');
    setQuickPlanOpen(false);
    setTargetId('');
    setTargetQuery('');
    loadTree(countryCode, type)
      .then((data) => {
        if (alive) {
          setTree(data);
          if (linkedVehicle.current) {
            const id = linkedVehicle.current;
            const vehicle = data.vehicles.find(v => v.unit_id === id);
            linkedVehicle.current = null;
            if (vehicle) setDetail(vehicle);
            else setStrayVehicle(id);
          }
          setLoading(false);
          viewport.current?.scrollTo(0, 0);
        }
      })
      .catch(() => {
        if (alive) {
          setTree(null);
          setLoading(false);
          setTreeError(true);
        }
      });
    return () => {
      alive = false;
    };
  }, [countryCode, type, retry]);
  useEffect(() => {
    if (preserveSettings.current) return;
    try {
      localStorage.setItem(
        'wt-settings',
        JSON.stringify({ country: countryCode, type, mode }),
      );
    } catch {
      /* Private browsing can disable storage. */
    }
  }, [countryCode, type, mode]);
  useEffect(() => followTreeAddress(countryCode, type, activeTree?.vehicles, linkedVehicle,
    setDetail, setCountryCode, setType, setMode), [countryCode, type, activeTree]);
  useEffect(() => {
    if (strayVehicle || (goal && preserveSettings.current)) return;
    writeTreeAddress({ country: countryCode, type, mode }, detail?.unit_id ?? linkedVehicle.current);
  }, [countryCode, type, mode, detail, activeTree, strayVehicle, goal]);

  const country = index?.countries.find((country) => country.code === countryCode);
  // A saved fleet tree for a nation that has none falls back to its ground tree.
  useEffect(() => {
    if (country && !hasTree(country, type)) {
      if (linkedTree && preserveSettings.current) setNotice(UNKNOWN_TREE);
      setType('ground');
      setMode((previous) => normalizeMode(previous, 'ground'));
    }
  }, [country, type]);
  const selectedVehicles =
    activeTree?.vehicles.filter((vehicle) => selected.has(vehicle.unit_id)) ?? [];
  const ownedCount = activeTree?.vehicles.filter((vehicle) => owned.has(vehicle.unit_id)).length ?? 0;
  const undoable = cleared?.tree === planKey && !!activeTree && !selectedVehicles.length;
  const totalRp = selectedVehicles.reduce((sum, vehicle) => sum + (vehicle.research_rp ?? 0), 0);
  const totalSl = silverTotal(selectedVehicles);
  const fullSl = selectedVehicles.reduce((sum, vehicle) => sum + (vehicle.purchase_sl ?? 0), 0);
  const squadronRp = selectedVehicles.reduce((sum, vehicle) => sum + (vehicle.squadron_research_rp ?? 0), 0);
  const [exporting, setExporting] = useState(false);
  const routeInfo = plannedRoute
    ? `目标：${plannedRoute.targets
        .flatMap((id) => activeTree?.vehicles.filter((vehicle) => vehicle.unit_id === id) ?? [])
        .map((vehicle) => vehicleName(vehicle, names, chinese))
        .join('、')} · 新增 ${plannedRoute.added} 辆（其中 ${plannedRoute.extra} 辆用于满足等级解锁），已选载具保留`
    : '';
  // Export the full tree and the displayed plan together at 100 % zoom.
  async function exportPlan() {
    const canvas = viewport.current?.querySelector<HTMLElement>('.tree-canvas');
    const plan = planBar.current;
    if (!activeTree || !canvas || !plan || exporting) return;
    setExporting(true);
    try {
      const country = index?.countries.find((c) => c.code === countryCode)?.name ?? activeTree.country;
      const blob = await renderTreeImage({
        tree: canvas,
        title: `${country} ${activeTree.vehicle_type_name}科技树`,
        subtitle: `${modeLabel(mode)} · ${new Date().toLocaleDateString('zh-CN')}${routeInfo ? ` · ${routeInfo}` : ''}`,
        flag: replayCountries[countryCode]?.flag,
        plan,
      });
      const day = new Date().toISOString().slice(0, 10).replaceAll('-', '');
      download(blob, `科技树-${country}-${activeTree.vehicle_type_name}-${day}.jpg`);
    } catch {
      alert(uiText('图片生成失败，请稍后重试。'));
    } finally {
      setExporting(false);
    }
  }

  const filteredTree = useMemo(() => {
    if (!activeTree) return null;
    const matches = vehicleMatcher(query);
    return {
      ...activeTree,
      vehicles: activeTree.vehicles.filter(
        (vehicle) =>
          (rank === 'all' || vehicle.rank === rank) && accepts(battleRatingLabel(vehicle,mode),brFilter) &&
          matches(vehicle.unit_id, vehicle.vehicle, names?.vehicles[vehicle.unit_id]),
      ),
    };
  }, [activeTree, names, query, rank, mode, brFilter]);
  useScrollHint(viewport, filteredTree);
  useLayoutEffect(() => {
    if (query.trim() && filteredTree?.vehicles.length && !loading) revealMatch(viewport.current);
  }, [filteredTree, loading, query]);
  /** A vehicle of another tree, chosen among the matches: its tree opens first. */
  const openFound = (found: FoundVehicle) => {
    setGoal(found);
    setQuery('');
    setRank('all'); setBrFilter('');
    setCountryCode(found.country);
    setType(found.type);
    setMode((previous) => normalizeMode(previous, found.type));
  };
  useEffect(() => {
    if (!strayVehicle || !index || !names) return;
    let alive = true;
    const known = Object.hasOwn(names.vehicles, strayVehicle);
    void (known ? findVehicle(strayVehicle, index.countries) : Promise.resolve(null)).then((found) => {
      if (!alive) return;
      setStrayVehicle(null);
      if (found) openFound(found);
      else setNotice(UNKNOWN_VEHICLE);
    }).catch(() => {
      if (alive) setTreeError(true);
    });
    return () => {
      alive = false;
    };
  }, [strayVehicle, index, names, retry]);
  useEffect(() => {
    if (detail) setNotice('');
  }, [detail]);
  useEffect(() => {
    if (!goal || activeTree?.country_code !== goal.country || activeTree.vehicle_type !== goal.type) return;
    const vehicle = activeTree.vehicles.find((item) => item.unit_id === goal.vehicle.unit_id);
    setGoal(null);
    if (!vehicle) return;
    setDetail(vehicle);
    // Behind the open card the tree stands at the vehicle, or at the folder it is in.
    const places = [vehicle, ...activeTree.vehicles.filter((item) => item.group_id && item.group_id === vehicle.group_id)];
    requestAnimationFrame(() => {
      const card = places.map((item) => viewport.current?.querySelector(`[data-vehicle-id="${CSS.escape(item.unit_id)}"]`)).find(Boolean);
      if (card) revealMatch(viewport.current, card);
    });
  }, [activeTree, goal]);
  const ranks = [...new Set(activeTree?.vehicles.map((vehicle) => vehicle.rank) ?? [])];
  const researchTargets =
    activeTree?.vehicles.filter(canResearch) ?? [];
  // Targets already on the list leave the menu, so the next pick is always one that can be added.
  const matchesTarget = vehicleMatcher(targetQuery);
  const matchingTargets = researchTargets.filter(
    (vehicle) =>
      !targetIds.includes(vehicle.unit_id) &&
      !owned.has(vehicle.unit_id) &&
      matchesTarget(vehicle.unit_id, vehicle.vehicle, names?.vehicles[vehicle.unit_id]),
  );
  // Nothing is chosen until the user picks a target, chose its card, or a search leaves only one.
  const quickTarget =
    matchingTargets.find((vehicle) => vehicle.unit_id === targetId) ??
    (targetQuery.trim() && matchingTargets.length === 1 ? matchingTargets[0] : undefined);
  const listedTargets = targetIds.flatMap((id) => researchTargets.filter((vehicle) => vehicle.unit_id === id));
  // With targets on the list the route covers all of them; otherwise the one picked in the menu.
  const routeTargets = listedTargets.length ? listedTargets : quickTarget ? [quickTarget] : [];
  const clear = () => {
    setCleared({ tree: planKey, plan, at: Date.now() });
    updatePlan((previous) => ({ ...previous, selected: new Set(), route: null }));
    setTargetId('');
  };
  const undoClear = () => {
    // The second half of a double click on the bin is not an answer.
    if (!cleared || Date.now() - cleared.at < 400) return;
    updatePlan((previous) => ({ ...cleared.plan, goals: previous.goals }));
    setCleared(null);
  };
  /** Marks a vehicle with all it needs on its line, or takes back the mark of this one. */
  function toggleOwned(vehicle: Vehicle) {
    if (!activeTree) return;
    if (owned.has(vehicle.unit_id)) return changeOwned((ids) => ids.delete(vehicle.unit_id));
    const line = withPrerequisites(activeTree, vehicle, owned);
    changeOwned((ids) => line.forEach((id) => ids.add(id)));
    updatePlan((previous) =>
      line.some((id) => previous.selected.has(id) || previous.goals.includes(id))
        ? {
            selected: new Set([...previous.selected].filter((id) => !line.includes(id))),
            route: null,
            goals: previous.goals.filter((id) => !line.includes(id)),
          }
        : previous,
    );
  }
  function toggleSelection(vehicle: Vehicle) {
    if (marking) return toggleOwned(vehicle);
    // Nothing is left to plan for it; its card has the mark to take back.
    if (owned.has(vehicle.unit_id)) return setDetail(vehicle);
    if (!selected.has(vehicle.unit_id)) {
      if (canResearch(vehicle)) setTargetId(vehicle.unit_id);
    } else if (targetId === vehicle.unit_id) setTargetId('');
    updatePlan((previous) => {
      const next = new Set(previous.selected);
      if (!next.delete(vehicle.unit_id)) next.add(vehicle.unit_id);
      return { ...previous, selected: next, route: null };
    });
  }
  function closeQuickPlan() {
    setQuickPlanOpen(false);
    planTrigger.current?.focus({ preventScroll: true });
  }
  function selectRoute(target: Vehicle | Vehicle[]) {
    const targets = Array.isArray(target) ? target : [target];
    if (!activeTree || !targets.length) return;
    // Vehicles the user already chose stay chosen; the route only adds what is missing. Owned ones cost nothing
    // and count for opening the ranks.
    updatePlan((previous) => {
      const route = planResearch(activeTree, targets, [...owned, ...previous.selected]);
      return {
        ...previous,
        selected: new Set(route.vehicles.map((item) => item.unit_id).filter((id) => !owned.has(id))),
        route: {
          targets: targets.map((item) => item.unit_id),
          added: route.addedCount,
          extra: route.extraCount,
        },
      };
    });
    setExpanded(new Set());
    setQuery('');
    setRank('all'); setBrFilter('');
    setDetail(null);
    if (planPanel.current) closeQuickPlan();
    setMarking(false);
    setTargetId(targets[targets.length - 1].unit_id);
  }
  useEffect(() => {
    if (!activeTree) return;
    return registerResearchTool(activeTree, owned, (vehicle) => {
      flushSync(() => selectRoute(vehicle));
    });
  }, [activeTree, names, chinese, owned]);

  const [expandedView, setExpandedView] = useState(false);
  useEffect(() => {
    if (expandedView) return watchExpandedTree(() => setExpandedView(false));
  }, [expandedView]);

  return (
    <div className="app-shell" data-expanded={expandedView}>
      <SiteHeader current="/tree/" />
      <main className="main" data-marking={marking || undefined}>
        <header className="page-header">
          <div>
            <h1>
              {uiText(country?.name ?? '')}
              <span>{uiText(types.find((item) => item.code === type)?.label)}{/^(?:zh|ja)/.test(siteLanguage) ? '' : ' '}{uiText("科技树")}</span>
            </h1>
          </div>
          <MobileTreeControls countries={index?.countries ?? []} country={country}
            flagFor={code => replayCountries[code]?.flag} type={type}
            branches={types.map(item => ({code:item.code, label:item.label, disabled:!hasTree(country,item.code)}))}
            icon={types.map(item => item.code === type ? <item.icon key={item.code} size={17} /> : null)}
            onCountry={item => {
              chooseTree();
              setCountryCode(item.code);
              if (!hasTree(item,type)) { setType('ground'); setMode(previous => normalizeMode(previous,'ground')); }
            }}
            onType={next => { chooseTree(); setType(next); setMode(previous => normalizeMode(previous,next)); }}
            searching={!!query} filtered={!!brFilter || rank !== 'all' || mode !== 'rb'} />
          <div className="header-controls">
            <div className="mode-control">
              <span>{uiText("战斗模式")}</span>
              <div className="mode-tabs" aria-label={uiText("战斗模式")}>
                {availableModes(type).map((item) => (
                  <button
                    key={item.code}
                    className={mode === item.code ? 'active' : ''}
                    aria-pressed={mode === item.code}
                    onClick={() => { chooseTree(); setMode(item.code); }}
                  >
                    {uiText(item.label)} <small>{uiText(item.code.toUpperCase())}</small>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </header>
        <section className="workspace" aria-label={uiText("科技树工作区")}>
          <div className="tree-toolbar">
            <div className="tree-switcher">
              <nav aria-label={uiText("国家选择")} className="flag-list" ref={flags}>
                {index?.countries.map((item) => (
                  <button
                    key={item.code}
                    className="flag-button"
                    aria-pressed={countryCode === item.code}
                    aria-label={uiText(item.name)}
                    title={uiText(item.name)}
                    onPointerEnter={() => {
                      if (countryCode !== item.code) void loadTree(item.code, hasTree(item, type) ? type : 'ground').catch(() => {});
                    }}
                    onClick={() => {
                      chooseTree();
                      setCountryCode(item.code);
                      // Nations without a fleet open their ground tree instead.
                      if (!hasTree(item, type)) {
                        setType('ground');
                        setMode((previous) => normalizeMode(previous, 'ground'));
                      }
                    }}
                  >
                    {replayCountries[item.code] ? (
                      <img src={replayCountries[item.code].flag} alt="" draggable={false} />
                    ) : (
                      <span>{uiText(item.code.slice(0, 2).toUpperCase())}</span>
                    )}
                  </button>
                ))}
              </nav>
              <span className="scroll-more flag-more" aria-hidden="true" />
              <nav className="branch-tabs" aria-label={uiText("兵种")}>
                {types.map((item) => (
                  <button
                    key={item.code}
                    aria-pressed={type === item.code}
                    aria-label={uiText(item.label)}
                    title={
                      uiText(hasTree(country, item.code)
                        ? item.label
                        : `${country?.name ?? ''}没有${item.label}`)
                    }
                    disabled={!hasTree(country, item.code)}
                    onPointerEnter={() => {
                      if (type !== item.code && hasTree(country, item.code)) void loadTree(countryCode, item.code).catch(() => {});
                    }}
                    onClick={() => {
                      chooseTree();
                      setType(item.code);
                      setMode((previous) => normalizeMode(previous, item.code));
                    }}
                  >
                    <item.icon size={17} />
                  </button>
                ))}
              </nav>
              <span className="tree-count">
                {activeTree
                  ? (query.trim() || rank !== 'all' || brFilter) && filteredTree
                    ? `${uiText(filteredTree.vehicles.length)} / ${uiText(activeTree.vehicles.length)}`
                    : uiText(activeTree.vehicles.length)
                  : '—'}{' '}
                {countText(type, uiText(isNaval(type) ? '艘舰艇' : '辆载具'))}
              </span>
            </div>
            <div className="filters">
              <label className="search-field">
                <Search size={16} />
                <input
                  ref={searchField}
                  aria-label={uiText("搜索载具")}
                  placeholder={uiText("搜索载具…")}
                  value={query}
                  onChange={(event) => {
                    setQuery(event.target.value);
                    viewport.current?.scrollTo(0, 0);
                  }}
                />
                {query.trim() && <output>{filteredTree?.vehicles.length ?? '…'}</output>}
                {uiText(query && (
                  <button aria-label={uiText("清空搜索")} onClick={() => {
                    setQuery('');
                    searchField.current?.focus({ preventScroll: true });
                  }}>
                    <X size={14} />
                  </button>
                ))}
              </label>
              <select className="wt-br-pick" aria-label={translate('权重筛选','Filter by BR')} value={brFilter} onChange={e => setBrFilter(e.target.value)}>
                <option value="">{translate('全部权重','All BRs')}</option>
                {ratings.map(r => <option key={r} value={r}>BR {r}</option>)}
              </select>
              <select
                aria-label={uiText("等级筛选")}
                value={rank}
                onChange={(event) => {
                  setRank(event.target.value);
                  viewport.current?.scrollTo(0, 0);
                }}
              >
                <option value="all">{uiText("全部等级")}</option>
                {ranks.map((rank) => (
                  <option key={rank} value={rank}>{uiText("等级 ")}{uiText(rank)}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="tree-viewport" ref={viewport} aria-busy={loading}>
            {error ? (
              <div className="empty-state" role="alert">
                <Shield size={32} />
                <h2>{uiText("数据读取失败")}</h2>
                <button className="primary-button" onClick={() => setRetry((value) => value + 1)}>{uiText("重新加载")}</button>
              </div>
            ) : loading || !index || !names ? (
              <div className="empty-state">
                <span className="spinner" />
                <p>{uiText("正在加载科技树…")}</p>
              </div>
            ) : !filteredTree?.vehicles.length ? (
              <FoundElsewhere
                query={query}
                countries={index.countries}
                country={countryCode}
                type={type}
                mode={mode}
                names={names}
                chinese={chinese}
                onOpen={(found) => { chooseTree(); openFound(found); }}
              >
                <div className="empty-state">
                  <Search size={32} />
                  <h2>{uiText("没有找到匹配载具")}</h2>
                  <p>{uiText("尝试其他名称，或调整等级筛选。")}</p>
                  <button
                    onClick={() => {
                      setQuery('');
                      setRank('all'); setBrFilter('');
                    }}
                  >{uiText("重置筛选")}</button>
                </div>
              </FoundElsewhere>
            ) : (
              <TechTree
                tree={filteredTree}
                names={names}
                chinese={chinese}
                mode={mode}
                selected={selected}
                owned={owned}
                marking={marking}
                expanded={expanded}
                zoom={zoom}
                maxRank={Math.max(
                  ...(activeTree?.vehicles.map((vehicle) => vehicle.rank_number) ?? [0]),
                )}
                onSelect={toggleSelection}
                onDetails={(vehicle) => { setStrayVehicle(null); setDetail(vehicle); }}
                onGroup={(id) =>
                  setExpanded((previous) => {
                    return previous.has(id) ? new Set() : new Set([id]);
                  })
                }
              />
            )}
            {/* Room to scroll the last rows out from under the open quick research panel. */}
            {planOverlap > 0 && <div className="plan-panel-room" style={{ height: planOverlap }} aria-hidden="true" />}
          </div>
          <span className="scroll-more tree-more" aria-hidden="true" />
          <div className="tree-bottom">
            <div className="zoom-controls">
              <button
                aria-label={uiText("缩小科技树")}
                disabled={zoom <= MIN_TREE_ZOOM}
                onClick={() => zoomAtCenter(+(zoom - 0.1).toFixed(1))}
              >
                <Minus size={14} />
              </button>
              <span>{Math.round(zoom * 100)}%</span>
              <button
                aria-label={uiText("放大科技树")}
                disabled={zoom >= MAX_TREE_ZOOM}
                onClick={() => zoomAtCenter(+(zoom + 0.1).toFixed(1))}
              >
                <Plus size={14} />
              </button>
              <button aria-label={uiText("重置缩放")} onClick={() => zoomAtCenter(1)}>
                <RotateCcw size={13} />
              </button>
              <button className="tree-expand" type="button" aria-pressed={expandedView}
                onClick={() => setExpandedView(value => !value)}>
                {reviewLabel(expandedView ? 1 : 0)}
              </button>
            </div>
          </div>
        </section>
        <section ref={planBar} className="plan-bar" aria-label={uiText("研发计划")}>
          <span className="wt-plan-announcement" role="status" aria-live="polite" aria-atomic="true">
            {uiText("已选择")} {selectedVehicles.length}{countText(type, uiText(" 辆"))}, {formatNumber(totalRp)} RP, {formatNumber(totalSl)} SL
            {squadronRp > 0 && `, ${uiText("联队")} ${formatNumber(squadronRp)} RP`}
          </span>
          <div className="plan-label">
            <span className="plan-symbol">↗</span>
            <div>
              <b>{uiText(marking ? '点击载具标记已拥有' : '研发计划')}</b>
              <small>
                {uiText(routeInfo || selectedVehicles.length ? '按研发点估算 · 从零进度开始' : '选择载具，计算你的研发投入')}
              </small>
            </div>
          </div>
          <div className="plan-stat">
            <span>{uiText("已选择")}</span>
            <strong>
              {selectedVehicles.length}
              <small>{countText(type, uiText(" 辆"))}</small>
            </strong>
          </div>
          <div className="plan-stat">
            <span>{uiText("研发点")}</span>
            <strong className="rp-total">
              {uiText(formatNumber(totalRp))}
              <small role="img" data-currency="rp" aria-label={uiText("研发点")} title={uiText("研发点")} />
            </strong>
          </div>
          <div className="plan-stat">
            <span>{uiText("购买银狮")}</span>
            <strong className={totalSl < fullSl ? 'wt-sale' : undefined}>
              {totalSl < fullSl && <Was>{uiText(formatNumber(fullSl))}</Was>}{uiText(formatNumber(totalSl))}
              <small role="img" data-currency="sl" aria-label={uiText("购买银狮")} title={uiText("购买银狮")} />
            </strong>
          </div>
          {squadronRp > 0 && (
            <div className="plan-stat wt-squad-stat">
              <span>{uiText("联队")}</span>
              <strong>
                {formatNumber(squadronRp)}
                <small role="img" data-currency="rp" aria-label={uiText("研发点")} title={uiText("研发点")} />
              </strong>
            </div>
          )}
          <div className={undoable ? 'plan-actions undoing' : 'plan-actions'}>
            <button
              ref={planTrigger}
              className="quick-plan-button"
              disabled={!researchTargets.length}
              aria-expanded={quickPlanOpen}
              aria-controls="quick-research-panel"
              onClick={() => {
                setQuickPlanOpen((value) => !value);
                setMarking(false);
                setTargetQuery('');
              }}
            >
              <Route size={15} />{uiText(" 快速研发")}</button>
            <button
              className="owned-button"
              aria-pressed={marking}
              aria-label={uiText(marking ? '完成标记' : '标记已拥有的载具')}
              title={uiText(marking ? '完成标记' : '标记已拥有的载具')}
              disabled={!activeTree}
              onClick={() => {
                setMarking((value) => !value);
                setQuickPlanOpen(false);
              }}
            >
              <CircleCheckBig size={16} />
              <span>{uiText(marking ? '完成' : '已拥有')}</span>
              {!marking && ownedCount > 0 && <b>{ownedCount}</b>}
            </button>
            <button
              className="export-plan-button"
              aria-label={uiText("导出图片")}
              title={uiText("把科技树（含已选择的载具）导出为图片")}
              disabled={!activeTree || exporting}
              onClick={() => void exportPlan()}
            >
              <Download size={16} />
              <span>{uiText(exporting ? '生成中…' : '导出图片')}</span>
            </button>
            {/* One button, so keyboard focus stays on it. */}
            <button
              aria-label={uiText(undoable ? '撤销清空' : '清空选择')}
              title={uiText(undoable ? '撤销清空' : '清空选择')}
              disabled={!undoable && !selectedVehicles.length}
              onClick={undoable ? undoClear : clear}
            >
              {undoable ? (
                <>
                  <Undo2 size={16} />
                  <span>{uiText('撤销清空')}</span>
                </>
              ) : (
                <Trash2 size={16} />
              )}
            </button>
          </div>
        </section>
        {notice && (
          <p className="tree-notice" role="status">
            <span>{uiText(notice)}</span>
            <button type="button" aria-label={uiText("关闭")} onClick={() => setNotice('')}>×</button>
          </p>
        )}
        {quickPlanOpen && (
          <section
            ref={planPanel}
            className="plan-panel quick-research-panel"
            id="quick-research-panel"
            aria-label={uiText("快速研发计算")}
            onKeyDown={(event) => {
              if (event.key !== 'Escape' || event.defaultPrevented || event.nativeEvent.isComposing) return;
              event.preventDefault();
              closeQuickPlan();
            }}
          >
            <div className="plan-panel-header">
              <div>
                <b>{uiText("快速研发")}</b>
                <p>{uiText("选择一个或多个目标，自动补齐前置载具和等级解锁所需载具，计算资源合计。")}</p>
              </div>
              <button aria-label={uiText("关闭快速研发")} onClick={closeQuickPlan}>
                <X size={18} />
              </button>
            </div>
            <form
              className="quick-research-form"
              onSubmit={(event) => {
                event.preventDefault();
                selectRoute(routeTargets);
              }}
            >
              <label>{uiText("搜索目标")}<input
                  aria-label={uiText("搜索研发目标")}
                  autoFocus
                  placeholder={uiText("输入载具名称或 ID…")}
                  value={targetQuery}
                  onChange={(event) => setTargetQuery(event.target.value)}
                />
              </label>
              <label>{uiText("目标载具")}<select
                  aria-label={uiText("目标载具")}
                  value={quickTarget?.unit_id ?? ''}
                  disabled={!matchingTargets.length}
                  onChange={(event) => setTargetId(event.target.value)}
                >
                  <option value="" disabled hidden={!!matchingTargets.length}>
                    {uiText(matchingTargets.length ? '请选择' : '没有匹配的可研发载具')}
                  </option>
                  {matchingTargets.map((vehicle) => (
                    <option key={vehicle.unit_id} value={vehicle.unit_id}>
                      {uiText(vehicleName(vehicle, names, chinese))}{uiText(" · 等级 ")}{uiText(vehicle.rank)}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                className="quick-target-add"
                disabled={!quickTarget || targetIds.length >= MAX_ROUTE_TARGETS}
                onClick={() => {
                  if (!quickTarget) return;
                  setTargetIds((ids) => [...ids, quickTarget.unit_id].slice(0, MAX_ROUTE_TARGETS));
                  setTargetQuery('');
                  setTargetId('');
                }}
              >
                <Plus size={16} />{uiText(" 添加目标 ")}{targetIds.length}/{MAX_ROUTE_TARGETS}
              </button>
              <button className="primary-button" type="submit" disabled={!routeTargets.length}>
                <Route size={16} />
                {uiText(listedTargets.length > 1 ? `计算 ${listedTargets.length} 个目标的路线` : '计算研发路线')}
              </button>
            </form>
            {listedTargets.length > 0 && (
              <ul className="quick-target-list" aria-label={uiText("研发目标")}>
                {listedTargets.map((vehicle) => (
                  <li key={vehicle.unit_id}>
                    {uiText(vehicleName(vehicle, names, chinese))}
                    <small>{uiText("等级 ")}{uiText(vehicle.rank)}</small>
                    <button
                      type="button"
                      aria-label={uiText(`移除目标 ${vehicleName(vehicle, names, chinese)}`)}
                      onClick={() => setTargetIds((ids) => ids.filter((id) => id !== vehicle.unit_id))}
                    >
                      <X size={13} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <p className="quick-research-note">{uiText("最多 ")}{MAX_ROUTE_TARGETS}{uiText(" 个目标，会一起规划，共用前置与等级解锁载具。已扣除标为已拥有的载具，其余从零进度按研发点估算；银狮仅包含载具购买费用。采用贪心规划，不保证全局最低费用。")}</p>
          </section>
        )}
        <VehicleDirectoryLinks country={countryCode} type={type} />
      </main>
      {detail && activeTree && (
        <VehicleDetails
          key={detail.unit_id}
          vehicle={detail}
          country={countryCode}
          type={type}
          mode={mode}
          chinese={chinese}
          names={names}
          owned={owned.has(detail.unit_id)}
          onOwned={() => toggleOwned(detail)}
          onClose={() => setDetail(null)}
          onPlan={() => selectRoute(detail)}
        />
      )}
    </div>
  );
}

import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { ChevronDown, SlidersHorizontal } from 'lucide-react';
import costRpIcon from '../tree/cost-rp.svg';
import costSlIcon from '../tree/cost-sl.svg';
import { siteLanguage, siteLanguageTag, uiText, type SiteLanguage } from '../shared/site-language';
import { useVehicleNames } from '../shared/vehicle-display-names';
import type { BattlePerformance, Replay } from './core';
import './reward-estimate.css';

type EconMode = 'arcade' | 'historical' | 'simulation';

interface ModeEcon {
  rewardMul: number;
  expMul: number;
  repairCost: number;
  repairStock?: number;
}

type EconomyMap = Record<string, Partial<Record<EconMode, ModeEcon>>>;

export interface RewardSettings {
  premium: boolean;
  rpBooster: number;
  slBooster: number;
  talisman: boolean;
  spadedRepair: boolean;
}

const STORAGE_KEY = 'wt-reward-est-v1';
const BOOSTER_OPTIONS = [0, 10, 15, 30, 50, 75, 100, 150, 200, 300, 500] as const;

const DEFAULT_SETTINGS: RewardSettings = {
  premium: true,
  rpBooster: 0,
  slBooster: 0,
  talisman: false,
  spadedRepair: true,
};

type LocaleMap = Record<Exclude<SiteLanguage, 'zh'>, string>;

const EST_LABELS: Record<string, LocaleMap> = {
  估算: {
    'zh-TW': '估算',
    en: 'Est.',
    ru: 'Оценка',
    de: 'Schätzung',
    fr: 'Est.',
    es: 'Est.',
    pt: 'Est.',
    pl: 'Szac.',
    ja: '推定',
    ko: '추정',
  },
  明细: {
    'zh-TW': '明細',
    en: 'Details',
    ru: 'Детали',
    de: 'Details',
    fr: 'Détails',
    es: 'Detalles',
    pt: 'Detalhes',
    pl: 'Szczegóły',
    ja: '内訳',
    ko: '상세',
  },
  设置: {
    'zh-TW': '設定',
    en: 'Settings',
    ru: 'Настройки',
    de: 'Einstellungen',
    fr: 'Paramètres',
    es: 'Ajustes',
    pt: 'Configurações',
    pl: 'Ustawienia',
    ja: '設定',
    ko: '설정',
  },
  收益估算: {
    'zh-TW': '收益估算',
    en: 'Reward estimate',
    ru: 'Оценка награды',
    de: 'Belohnungsschätzung',
    fr: 'Estimation des gains',
    es: 'Estimación de recompensa',
    pt: 'Estimativa de recompensa',
    pl: 'Szacowana nagroda',
    ja: '報酬推定',
    ko: '보상 추정',
  },
  时间收益: {
    'zh-TW': '時間收益',
    en: 'Time played',
    ru: 'За время в бою',
    de: 'Gefechtszeit',
    fr: 'Temps de jeu',
    es: 'Tiempo de batalla',
    pt: 'Tempo de batalha',
    pl: 'Czas w bitwie',
    ja: '活動時間',
    ko: '전투 시간',
  },
  行动收益: {
    'zh-TW': '行動收益',
    en: 'Actions',
    ru: 'Боевые действия',
    de: 'Gefechtsaktionen',
    fr: 'Actions',
    es: 'Acciones',
    pt: 'Ações',
    pl: 'Akcje bojowe',
    ja: '戦闘行動',
    ko: '전투 행동',
  },
  技术奖励: {
    'zh-TW': '技術獎勵',
    en: 'Skill bonus',
    ru: 'Бонус за мастерство',
    de: 'Fähigkeitsbonus',
    fr: 'Bonus de maîtrise',
    es: 'Bono de habilidad',
    pt: 'Bônus de habilidade',
    pl: 'Premia za umiejętności',
    ja: 'スキルボーナス',
    ko: '실력 보너스',
  },
  胜负加成: {
    'zh-TW': '勝負加成',
    en: 'Mission bonus',
    ru: 'Награда за исход',
    de: 'Missionsbonus',
    fr: 'Bonus de mission',
    es: 'Bono de misión',
    pt: 'Bônus de missão',
    pl: 'Premia za wynik',
    ja: '勝敗ボーナス',
    ko: '승패 보너스',
  },
  阵亡维修: {
    'zh-TW': '陣亡維修',
    en: 'Repair cost',
    ru: 'Ремонт',
    de: 'Reparaturkosten',
    fr: 'Réparation',
    es: 'Reparación',
    pt: 'Reparo',
    pl: 'Naprawa',
    ja: '修理費',
    ko: '수리비',
  },
  高级账号: {
    'zh-TW': '高級帳號',
    en: 'Premium account',
    ru: 'Премиум-аккаунт',
    de: 'Premium-Konto',
    fr: 'Compte premium',
    es: 'Cuenta premium',
    pt: 'Conta premium',
    pl: 'Konto premium',
    ja: 'プレミアムアカウント',
    ko: '프리미엄 계정',
  },
  护身符: {
    'zh-TW': '護身符',
    en: 'Talisman',
    ru: 'Талисман',
    de: 'Talisman',
    fr: 'Talisman',
    es: 'Talismán',
    pt: 'Talismã',
    pl: 'Talizman',
    ja: 'タリスマン',
    ko: '부적',
  },
  研发加成: {
    'zh-TW': '研發加成',
    en: 'RP booster',
    ru: 'Усилитель ОИ',
    de: 'FP-Booster',
    fr: 'Booster RP',
    es: 'Potenciador PI',
    pt: 'Impulsionador PP',
    pl: 'Karta PB',
    ja: 'RP ブースター',
    ko: 'RP 부스터',
  },
  银狮加成: {
    'zh-TW': '銀獅加成',
    en: 'SL booster',
    ru: 'Усилитель СЛ',
    de: 'SL-Booster',
    fr: 'Booster SL',
    es: 'Potenciador LP',
    pt: 'Impulsionador SL',
    pl: 'Karta SL',
    ja: 'SL ブースター',
    ko: 'SL 부스터',
  },
  完全体维修: {
    'zh-TW': '完全體維修',
    en: 'Spaded repair',
    ru: 'Ремонт в топе',
    de: 'Vollausbau-Reparatur',
    fr: 'Réparation max',
    es: 'Reparación al máximo',
    pt: 'Reparo completo',
    pl: 'Pełna naprawa',
    ja: '全改修修理費',
    ko: '풀업 수리비',
  },
  净收益: {
    'zh-TW': '淨收益',
    en: 'Net SL',
    ru: 'Чистыми СЛ',
    de: 'Netto-SL',
    fr: 'SL nets',
    es: 'LP netos',
    pt: 'SL líquidos',
    pl: 'SL netto',
    ja: '純収入',
    ko: '순수익',
  },
  总银狮: {
    'zh-TW': '總銀獅',
    en: 'Gross SL',
    ru: 'Валовые СЛ',
    de: 'Brutto-SL',
    fr: 'SL bruts',
    es: 'LP brutos',
    pt: 'SL brutos',
    pl: 'SL brutto',
    ja: '総 SL',
    ko: '총 SL',
  },
  '没有击杀、助攻或占点时，银狮收入按 0 计；高级账号扣完维修费后最低为 0。': {
    'zh-TW': '沒有擊殺、助攻或佔點時，銀獅收入按 0 計；高級帳號扣完維修費後最低為 0。',
    en: 'Without kills, assists or captures the Silver Lions income counts as 0; with a premium account the result after repairs never falls below 0.',
    ru: 'Без уничтожений, помощи и захватов доход в серебряных львах считается равным 0; с премиум-аккаунтом итог после ремонта не опускается ниже 0.',
    de: 'Ohne Abschüsse, Unterstützungen oder Eroberungen zählt das Einkommen an Silberlöwen als 0; mit Premium-Konto fällt das Ergebnis nach Reparatur nicht unter 0.',
    fr: 'Sans destruction, assistance ni capture, le gain en Lions d’argent compte pour 0 ; avec un compte premium, le résultat après réparation ne descend pas sous 0.',
    es: 'Sin bajas, asistencias ni capturas, los Leones de plata cuentan como 0; con cuenta premium el resultado tras reparar no baja de 0.',
    pt: 'Sem abates, assistências ou capturas, o ganho em Leões de Prata conta como 0; com conta premium o resultado após o reparo não fica abaixo de 0.',
    pl: 'Bez zniszczeń, asyst i przejęć przychód w Srebrnych Lwach liczy się jako 0; z kontem premium wynik po naprawie nie spada poniżej 0.',
    ja: '撃破・アシスト・占領がない場合、シルバーライオン収入は 0 とします。プレミアムアカウントでは修理費を引いても 0 を下回りません。',
    ko: '격파, 지원, 점령이 없으면 실버 라이언 수입은 0으로 계산합니다. 프리미엄 계정은 수리비를 빼도 0 아래로 내려가지 않습니다.',
  },
  估算仅供参考: {
    'zh-TW': '基於載具倍率、時長與戰績估算，實際結算以遊戲為準。',
    en: 'Estimated from vehicle multipliers, battle duration, and scoreboard; actual in-game rewards may vary.',
    ru: 'Оценка по множителям техники, длительности и результатам боя; итоговая награда в игре может отличаться.',
    de: 'Geschätzt anhand von Fahrzeugmultiplikatoren, Gefechtsdauer und Ergebnis; tatsächliche Belohnungen können abweichen.',
    fr: 'Estimation basée sur les multiplicateurs, la durée et le tableau des scores ; les gains réels peuvent varier.',
    es: 'Estimado según multiplicadores, duración y resultados; las recompensas reales pueden variar.',
    pt: 'Estimado com base nos multiplicadores, duração e placar; as recompensas reais podem variar.',
    pl: 'Szacunek na podstawie mnożników, czasu i wyników; rzeczywiste nagrody mogą się różnić.',
    ja: '兵器倍率・戦闘時間・戦績からの推定値です。実際のゲーム内報酬とは異なる場合があります。',
    ko: '장비 배율, 전투 시간, 전적을 기반으로 추정한 값이며 실제 게임 보상과 다를 수 있습니다.',
  },
};

function estText(zh: string): string {
  const translated = uiText(zh);
  if (siteLanguage === 'zh' || translated !== zh) return translated;
  const local = EST_LABELS[zh];
  return local ? local[siteLanguage] : zh;
}

// --- Shared reactive localStorage settings store (wt-reward-est-v1) ---

let cachedSettings: RewardSettings | null = null;
const settingsListeners = new Set<() => void>();

function readSettingsFromStorage(): RewardSettings {
  if (cachedSettings) return cachedSettings;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<RewardSettings>;
      cachedSettings = {
        premium: typeof parsed.premium === 'boolean' ? parsed.premium : DEFAULT_SETTINGS.premium,
        rpBooster:
          typeof parsed.rpBooster === 'number' && Number.isFinite(parsed.rpBooster) && parsed.rpBooster >= 0
            ? parsed.rpBooster
            : DEFAULT_SETTINGS.rpBooster,
        slBooster:
          typeof parsed.slBooster === 'number' && Number.isFinite(parsed.slBooster) && parsed.slBooster >= 0
            ? parsed.slBooster
            : DEFAULT_SETTINGS.slBooster,
        talisman: typeof parsed.talisman === 'boolean' ? parsed.talisman : DEFAULT_SETTINGS.talisman,
        spadedRepair:
          typeof parsed.spadedRepair === 'boolean' ? parsed.spadedRepair : DEFAULT_SETTINGS.spadedRepair,
      };
      return cachedSettings;
    }
  } catch {
    /* private browsing or malformed storage */
  }
  cachedSettings = { ...DEFAULT_SETTINGS };
  return cachedSettings;
}

function updateSettings(patch: Partial<RewardSettings>): void {
  const next: RewardSettings = { ...readSettingsFromStorage(), ...patch };
  cachedSettings = next;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    /* storage unavailable */
  }
  for (const listener of settingsListeners) listener();
}

function subscribeSettings(listener: () => void): () => void {
  settingsListeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key !== STORAGE_KEY) return;
    cachedSettings = null;
    for (const cb of settingsListeners) cb();
  };
  window.addEventListener('storage', onStorage);
  return () => {
    settingsListeners.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
}

function useRewardSettings(): [RewardSettings, (patch: Partial<RewardSettings>) => void] {
  const settings = useSyncExternalStore(subscribeSettings, readSettingsFromStorage, () => DEFAULT_SETTINGS);
  return [settings, updateSettings];
}

// --- Cached /vehicle-economy.json loader (supports both object-per-unit and compact table schemas) ---

let economyCache: EconomyMap | null = null;
let economyPromise: Promise<EconomyMap | null> | null = null;

function normMul(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return null;
  // Multipliers may be stored as ratio (e.g. 2.56, 3.4) or percent (e.g. 256, 340).
  return value > 20 ? value / 100 : value;
}

function normCost(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null;
  return value;
}

function parseEconomyPayload(raw: unknown): EconomyMap | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const map: EconomyMap = {};

  // Schema 1: compact table { fields: [...], vehicles: { id: [...] } } (Economy.tsx format)
  if (Array.isArray(obj.fields) && obj.vehicles && typeof obj.vehicles === 'object' && !Array.isArray(obj.vehicles)) {
    const fields = obj.fields.map(String);
    const idx = (name: string) => fields.indexOf(name);
    const iResearch = idx('research');
    const modeCols: [EconMode, string][] = [
      ['arcade', 'ab'],
      ['historical', 'rb'],
      ['simulation', 'sb'],
    ];
    for (const [unitId, row] of Object.entries(obj.vehicles as Record<string, unknown>)) {
      if (!Array.isArray(row)) continue;
      const research = iResearch >= 0 ? normMul(row[iResearch]) : null;
      const entry: Partial<Record<EconMode, ModeEcon>> = {};
      for (const [econMode, suffix] of modeCols) {
        const silver = normMul(row[idx(`silver_${suffix}`)]);
        const full = normCost(row[idx(`repair_full_${suffix}`)]);
        const stock = normCost(row[idx(`repair_${suffix}`)]);
        const exp = research ?? normMul(row[idx(`research_${suffix}`)]);
        if (silver !== null && exp !== null) {
          entry[econMode] = {
            rewardMul: silver,
            expMul: exp,
            repairCost: full ?? stock ?? 0,
            ...(stock !== null ? { repairStock: stock } : {}),
          };
        }
      }
      if (Object.keys(entry).length) map[unitId.toLowerCase()] = entry;
    }
    return Object.keys(map).length ? map : null;
  }

  // Schema 2: per-unit object map (either top-level or nested under units/vehicles)
  const source =
    (obj.units && typeof obj.units === 'object' && !Array.isArray(obj.units)
      ? (obj.units as Record<string, unknown>)
      : obj.vehicles && typeof obj.vehicles === 'object' && !Array.isArray(obj.vehicles)
        ? (obj.vehicles as Record<string, unknown>)
        : obj);

  const readModeField = (field: unknown, aliases: string[]): unknown => {
    if (typeof field === 'number') return field;
    if (field && typeof field === 'object' && !Array.isArray(field)) {
      const rec = field as Record<string, unknown>;
      for (const key of aliases) {
        if (rec[key] !== undefined && rec[key] !== null) return rec[key];
      }
    }
    return undefined;
  };

  const modeDefs: [EconMode, string[]][] = [
    ['arcade', ['arcade', 'ab']],
    ['historical', ['historical', 'realistic', 'rb']],
    ['simulation', ['simulation', 'simulator', 'sb']],
  ];

  for (const [unitId, unitVal] of Object.entries(source)) {
    if (!unitVal || typeof unitVal !== 'object' || Array.isArray(unitVal)) continue;
    const u = unitVal as Record<string, unknown>;
    const entry: Partial<Record<EconMode, ModeEcon>> = {};
    for (const [econMode, aliases] of modeDefs) {
      let sub: Record<string, unknown> | undefined;
      for (const alias of aliases) {
        const candidate = u[alias];
        if (candidate && typeof candidate === 'object' && !Array.isArray(candidate)) {
          sub = candidate as Record<string, unknown>;
          break;
        }
      }
      const rewardMul = normMul(sub?.rewardMul ?? sub?.silver ?? readModeField(u.rewardMul ?? u.silver, aliases));
      const expMul = normMul(
        sub?.expMul ?? sub?.research ?? readModeField(u.expMul ?? u.research, aliases),
      );
      const repairFull = normCost(
        sub?.repairCostFull ??
          sub?.spadedRepairCost ??
          sub?.repairFull ??
          sub?.repairCost ??
          sub?.repair ??
          readModeField(u.repairCostFull ?? u.spadedRepairCost ?? u.repairCost ?? u.repair, aliases),
      );
      const repairStock = normCost(
        sub?.repairCostStock ??
          sub?.stockRepairCost ??
          sub?.repairStock ??
          readModeField(u.repairCostStock ?? u.stockRepairCost ?? u.repairStock, aliases),
      );
      if (rewardMul !== null && expMul !== null) {
        entry[econMode] = {
          rewardMul,
          expMul,
          repairCost: repairFull ?? repairStock ?? 0,
          ...(repairStock !== null ? { repairStock } : {}),
        };
      }
    }
    if (Object.keys(entry).length) map[unitId.toLowerCase()] = entry;
  }

  return Object.keys(map).length ? map : null;
}

function loadVehicleEconomy(): Promise<EconomyMap | null> {
  if (economyCache) return Promise.resolve(economyCache);
  if (!economyPromise) {
    economyPromise = fetch('/vehicle-economy.json')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        const parsed = parseEconomyPayload(data);
        if (parsed) economyCache = parsed;
        return parsed;
      })
      .catch(() => null);
  }
  return economyPromise;
}

// --- Calibrated Reward Estimator Model ---

interface ModeRates {
  rpPerSec: number;
  winK: number;
  defeatK: number;
  killRp: number;
  assistRp: number;
  aiKillK: number;
  captureRp: number;
  killSl: number;
  assistSl: number;
  captureSl: number;
  timeSlPerSec: number;
}

// Calibrated Air RB base rates (verified against 9 real Air RB F-15E screenshots)
const AIR_RB_RATES: ModeRates = {
  rpPerSec: 2.055,
  winK: 0.467,
  defeatK: 0.2,
  killRp: 126,
  assistRp: 63,
  aiKillK: 0.3,
  captureRp: 90,
  killSl: 1650,
  assistSl: 720,
  captureSl: 1100,
  timeSlPerSec: 4.5,
};

function ratesForBattle(mode: string, vehicleType: string): ModeRates {
  const isAir = vehicleType === 'aircraft';
  const isShip = vehicleType === 'ship';
  if (isAir) {
    if (mode === 'arcade') {
      return { ...AIR_RB_RATES, rpPerSec: 1.45, killRp: 75, assistRp: 38, killSl: 950, assistSl: 420, timeSlPerSec: 3.0 };
    }
    if (mode === 'simulation') {
      return { ...AIR_RB_RATES, rpPerSec: 2.4, killRp: 160, assistRp: 80, killSl: 2100, assistSl: 900, timeSlPerSec: 5.5 };
    }
    return AIR_RB_RATES;
  }
  if (isShip) {
    return {
      ...AIR_RB_RATES,
      rpPerSec: mode === 'arcade' ? 1.45 : 1.75,
      killRp: mode === 'arcade' ? 85 : 110,
      assistRp: mode === 'arcade' ? 42 : 55,
      captureRp: 130,
      killSl: mode === 'arcade' ? 1350 : 1800,
      assistSl: mode === 'arcade' ? 600 : 800,
      captureSl: 1500,
      timeSlPerSec: 4.0,
    };
  }
  // Ground / mixed / helicopter
  if (mode === 'arcade') {
    return {
      ...AIR_RB_RATES,
      rpPerSec: 1.25,
      killRp: 65,
      assistRp: 32,
      captureRp: 100,
      killSl: 850,
      assistSl: 380,
      captureSl: 1100,
      timeSlPerSec: 2.6,
    };
  }
  if (mode === 'simulation') {
    return {
      ...AIR_RB_RATES,
      rpPerSec: 1.95,
      killRp: 120,
      assistRp: 60,
      captureRp: 160,
      killSl: 1500,
      assistSl: 680,
      captureSl: 1900,
      timeSlPerSec: 4.2,
    };
  }
  return {
    ...AIR_RB_RATES,
    rpPerSec: 1.65,
    killRp: 95,
    assistRp: 48,
    captureRp: 140,
    killSl: 1200,
    assistSl: 540,
    captureSl: 1600,
    timeSlPerSec: 3.4,
  };
}

/** Skill Bonus tiers by mode: returns bonus fraction of base RP (0, 0.15, 0.5, or 1.0). */
function skillBonusFraction(mode: string, vehicleType: string, kills: number): number {
  if (mode === 'arcade') {
    if (kills >= 9) return 1.0;
    if (kills >= 6) return 0.5;
    if (kills >= 4) return 0.15;
    return 0;
  }
  if (vehicleType === 'aircraft') {
    if (kills >= 4) return 1.0;
    if (kills >= 3) return 0.5;
    if (kills >= 2) return 0.15;
    return 0;
  }
  // Ground RB / SB / Naval / Helicopter
  if (kills >= 9) return 1.0;
  if (kills >= 6) return 0.5;
  if (kills >= 3) return 0.15;
  return 0;
}

function toEconMode(mode: string): EconMode {
  if (mode === 'arcade') return 'arcade';
  if (mode === 'simulation') return 'simulation';
  return 'historical';
}

interface EstimateBreakdown {
  totalRp: number;
  netSl: number;
  grossSl: number;
  timeRp: number;
  actionRp: number;
  skillRp: number;
  skillPct: number;
  winRp: number;
  repairSl: number;
  repairRatio: number;
  expMul: number;
  rewardMul: number;
  vehicleIds: string[];
}

function computeEstimate(
  item: Replay,
  stats: Extract<BattlePerformance, { status: 'available' }>,
  econ: EconomyMap,
  settings: RewardSettings,
): EstimateBreakdown | null {
  const econMode = toEconMode(item.mode);
  const candidates = [
    ...(stats.sortieVehicles ?? []).map((v) => v.id),
    ...(stats.vehicleStats?.vehicles ?? []).map((v) => v.id),
    ...(stats.usedVehicles ?? []).map((v) => v.id),
    ...(item.usedVehicles ?? []).map((v) => v.id),
  ];
  const uniqueIds = [...new Set(candidates.filter(Boolean))];
  const matched: { id: string; data: ModeEcon }[] = [];
  for (const id of uniqueIds) {
    const unit = econ[id.toLowerCase()];
    const modeData = unit?.[econMode] ?? unit?.historical ?? unit?.arcade ?? unit?.simulation;
    if (modeData) matched.push({ id, data: modeData });
  }
  if (!matched.length) return null;

  const avg = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;
  const expMul = avg(matched.map((m) => m.data.expMul));
  const rewardMul = avg(matched.map((m) => m.data.rewardMul));
  const repairBase = avg(
    matched.map((m) =>
      settings.spadedRepair ? m.data.repairCost : (m.data.repairStock ?? m.data.repairCost),
    ),
  );

  const rates = ratesForBattle(item.mode, item.vehicleType);
  const kills = Math.max(0, stats.kills ?? 0);
  const assists = Math.max(0, stats.assists ?? 0);
  const aiKills = Math.max(0, stats.aiKills ?? 0);
  const captures = Math.max(0, stats.captures ?? 0);
  const deaths = Math.max(0, stats.deaths ?? 0);
  const score = Math.max(0, stats.score ?? 0);
  const zoneDamage = Math.max(0, stats.zoneDamage ?? 0);
  const duration = Math.max(0, item.duration ?? 0);

  const hasAction = kills > 0 || assists > 0 || aiKills > 0 || captures > 0 || zoneDamage > 0;
  const hasScore = hasAction || score > 0;

  // Estimate effective alive duration.
  let effDur = duration;
  if (deaths > 0 && duration > 0) {
    if (item.vehicleType === 'aircraft' && item.mode === 'realistic') {
      effDur = duration * (hasScore ? 0.72 : 0.45);
    } else {
      effDur = duration * (hasScore ? 0.85 : 0.55);
    }
  }

  // Activity curve from scoreboard score.
  const activity = !hasScore
    ? 0
    : Math.min(0.98, Math.max(0.5, 0.55 + 0.43 * (1 - Math.exp(-score / 1200))));

  // Exact RP stacking: (1 + (prem ? 1 : 0)) * (talisman ? 2 : 1) + rpBooster / 100
  const rpStack = (1 + (settings.premium ? 1 : 0)) * (settings.talisman ? 2 : 1) + settings.rpBooster / 100;
  const rpMult = expMul * rpStack;

  // Outcome bonus factor (Air RB calibrated: winK = 0.467, defeatK = 0.2)
  const outcomeK =
    stats.outcome === 'victory'
      ? rates.winK
      : stats.outcome === 'defeat'
        ? rates.defeatK
        : (rates.winK + rates.defeatK) / 2;

  const baseTimeRp = effDur * rates.rpPerSec * activity;
  const baseZoneRp = zoneDamage > 0 ? Math.min(450, zoneDamage * 0.28) : 0;
  const baseActionRp =
    kills * rates.killRp +
    assists * rates.assistRp +
    aiKills * rates.killRp * rates.aiKillK +
    captures * rates.captureRp +
    baseZoneRp;

  const timeRp = Math.round(baseTimeRp * rpMult);
  const actionRp = Math.round(baseActionRp * rpMult);
  const winRp = Math.round((baseTimeRp + baseActionRp) * outcomeK * rpMult);

  // Skill Bonus applies to base RP (with vehicle expMul, without premium/booster).
  const skillFrac = skillBonusFraction(item.mode, item.vehicleType, kills);
  const skillRp = Math.round((baseTimeRp + baseActionRp) * expMul * skillFrac);
  const totalRp = Math.max(0, timeRp + actionRp + winRp + skillRp);

  // Silver Lions: zero-action games yield 0 SL.
  const slStack = 1 + (settings.premium ? 0.5 : 0) + settings.slBooster / 100;
  const slMult = rewardMul * slStack;
  let grossSl = 0;
  if (hasAction) {
    const baseZoneSl = zoneDamage > 0 ? Math.min(4500, zoneDamage * 2.5) : 0;
    const baseActionSl =
      kills * rates.killSl +
      assists * rates.assistSl +
      aiKills * rates.killSl * rates.aiKillK +
      captures * rates.captureSl +
      baseZoneSl;
    const baseTimeSl = effDur * rates.timeSlPerSec * activity;
    grossSl = Math.round((baseActionSl * (1 + outcomeK) + baseTimeSl) * slMult);
  }

  // Time-based repair: min(1, effDur / 620)
  const repairRatio = deaths > 0 ? Math.min(1, effDur / 620) : 0;
  const repairCount = deaths > 0 ? Math.min(deaths, Math.max(1, matched.length)) : 0;
  const repairSl = Math.round(repairBase * repairRatio * repairCount);

  // Premium Account provides repair insurance (net SL floor at 0).
  const rawNetSl = grossSl - repairSl;
  const netSl = settings.premium ? Math.max(0, rawNetSl) : rawNetSl;

  return {
    totalRp,
    netSl,
    grossSl,
    timeRp,
    actionRp,
    skillRp,
    skillPct: Math.round(skillFrac * 100),
    winRp,
    repairSl,
    repairRatio,
    expMul,
    rewardMul,
    vehicleIds: matched.map((m) => m.id),
  };
}

const fmtInt = (value: number) => Math.round(value).toLocaleString(siteLanguageTag);

export function RewardEstimate({
  item,
  stats,
}: {
  item: Replay;
  stats: BattlePerformance | undefined;
}) {
  const names = useVehicleNames();
  const [settings, setSettings] = useRewardSettings();
  const [economy, setEconomy] = useState<EconomyMap | null>(() => economyCache);
  const [openPanel, setOpenPanel] = useState<'none' | 'breakdown' | 'settings'>('none');

  useEffect(() => {
    if (economy) return;
    let alive = true;
    void loadVehicleEconomy().then((data) => {
      if (alive && data) setEconomy(data);
    });
    return () => {
      alive = false;
    };
  }, [economy]);

  const estimate = useMemo(() => {
    if (!economy || stats?.status !== 'available') return null;
    return computeEstimate(item, stats, economy, settings);
  }, [economy, item, stats, settings]);

  if (!estimate) return null;

  const vehicleSummary = estimate.vehicleIds
    .slice(0, 3)
    .map((id) => names.label(id, id))
    .join(' / ');

  return (
    <div className="reward-est" aria-label={estText('收益估算')}>
      <div className="reward-est-row">
        <span className="reward-est-label">{estText('估算')}</span>
        <span className="reward-est-value reward-est-rp">
          <strong>{fmtInt(estimate.totalRp)}</strong>
          <img className="reward-est-icon" src={costRpIcon} alt="RP" />
        </span>
        <span className="reward-est-sep" aria-hidden="true">
          ·
        </span>
        <span className={`reward-est-value reward-est-sl${estimate.netSl < 0 ? ' is-negative' : ''}`}>
          <strong>{fmtInt(estimate.netSl)}</strong>
          <img className="reward-est-icon" src={costSlIcon} alt="SL" />
        </span>
        <div className="reward-est-actions">
          <button
            type="button"
            className="reward-est-toggle"
            aria-expanded={openPanel === 'breakdown'}
            onClick={() => setOpenPanel((p) => (p === 'breakdown' ? 'none' : 'breakdown'))}
          >
            {estText('明细')}
            <ChevronDown size={13} className={openPanel === 'breakdown' ? 'is-open' : ''} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="reward-est-toggle"
            aria-expanded={openPanel === 'settings'}
            onClick={() => setOpenPanel((p) => (p === 'settings' ? 'none' : 'settings'))}
          >
            <SlidersHorizontal size={12} aria-hidden="true" />
            {estText('设置')}
          </button>
        </div>
      </div>

      {openPanel === 'breakdown' && (
        <div className="reward-est-panel">
          <div className="reward-est-meta">
            <span>{vehicleSummary}</span>
            <span>
              RP ×{estimate.expMul.toFixed(2)} · SL ×{estimate.rewardMul.toFixed(2)}
            </span>
          </div>
          <dl className="reward-est-grid">
            <div>
              <dt>{estText('时间收益')}</dt>
              <dd>
                {fmtInt(estimate.timeRp)}
                <img className="reward-est-icon-sm" src={costRpIcon} alt="" aria-hidden="true" />
              </dd>
            </div>
            <div>
              <dt>{estText('行动收益')}</dt>
              <dd>
                {fmtInt(estimate.actionRp)}
                <img className="reward-est-icon-sm" src={costRpIcon} alt="" aria-hidden="true" />
              </dd>
            </div>
            <div>
              <dt>
                {estText('技术奖励')}
                {estimate.skillPct > 0 && <small>+{estimate.skillPct}%</small>}
              </dt>
              <dd>
                {fmtInt(estimate.skillRp)}
                <img className="reward-est-icon-sm" src={costRpIcon} alt="" aria-hidden="true" />
              </dd>
            </div>
            <div>
              <dt>{estText('胜负加成')}</dt>
              <dd>
                {fmtInt(estimate.winRp)}
                <img className="reward-est-icon-sm" src={costRpIcon} alt="" aria-hidden="true" />
              </dd>
            </div>
            <div>
              <dt>{estText('总银狮')}</dt>
              <dd>
                {fmtInt(estimate.grossSl)}
                <img className="reward-est-icon-sm" src={costSlIcon} alt="" aria-hidden="true" />
              </dd>
            </div>
            <div>
              <dt>
                {estText('阵亡维修')}
                {estimate.repairSl > 0 && <small>{Math.round(estimate.repairRatio * 100)}%</small>}
              </dt>
              <dd className={estimate.repairSl > 0 ? 'is-cost' : undefined}>
                {estimate.repairSl > 0 ? `-${fmtInt(estimate.repairSl)}` : '0'}
                <img className="reward-est-icon-sm" src={costSlIcon} alt="" aria-hidden="true" />
              </dd>
            </div>
          </dl>
          {estimate.netSl === 0 && (
            <p className="reward-est-note">
              {estText('没有击杀、助攻或占点时，银狮收入按 0 计；高级账号扣完维修费后最低为 0。')}
            </p>
          )}
          <p className="reward-est-note">{estText('估算仅供参考')}</p>
        </div>
      )}

      {openPanel === 'settings' && (
        <div className="reward-est-panel reward-est-settings">
          <label className="reward-est-check">
            <input
              type="checkbox"
              checked={settings.premium}
              onChange={(e) => setSettings({ premium: e.target.checked })}
            />
            <span>{estText('高级账号')} (+100% RP / +50% SL)</span>
          </label>
          <label className="reward-est-check">
            <input
              type="checkbox"
              checked={settings.talisman}
              onChange={(e) => setSettings({ talisman: e.target.checked })}
            />
            <span>{estText('护身符')} (×2 RP)</span>
          </label>
          <label className="reward-est-check">
            <input
              type="checkbox"
              checked={settings.spadedRepair}
              onChange={(e) => setSettings({ spadedRepair: e.target.checked })}
            />
            <span>{estText('完全体维修')}</span>
          </label>
          <div className="reward-est-boosters">
            <label>
              <span>{estText('研发加成')}</span>
              <select
                value={settings.rpBooster}
                onChange={(e) => setSettings({ rpBooster: Number(e.target.value) })}
              >
                {BOOSTER_OPTIONS.map((pct) => (
                  <option key={pct} value={pct}>
                    {pct}%
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>{estText('银狮加成')}</span>
              <select
                value={settings.slBooster}
                onChange={(e) => setSettings({ slBooster: Number(e.target.value) })}
              >
                {BOOSTER_OPTIONS.map((pct) => (
                  <option key={pct} value={pct}>
                    {pct}%
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>
      )}
    </div>
  );
}

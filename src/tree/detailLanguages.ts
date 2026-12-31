import type { SiteLanguage } from '../shared/site-locales';
import type { JsonObject } from './types';
import { aircraftGunName, ammoType, engineName, radarModeText, roundName, sensorTitle } from './detailLocalization';
import { characteristicValue, chineseWeapon, parameterValue } from './displayNames';
import { formatLoadoutParameter } from './loadoutParameterDisplay';

// Only terms missing from the game and site dictionaries belong here.
const languages = ['en', 'ru', 'de', 'fr', 'es', 'pt', 'pl', 'ja', 'ko', 'zh-TW'] as const;
const words = {
  ground_search: ['Ground search', 'Поиск наземных целей', 'Bodensuche', 'Recherche au sol', 'Búsqueda terrestre', 'Busca terrestre', 'Wyszukiwanie celów naziemnych', '対地捜索', '지상 탐색', '對地搜索'],
  surfaceSearch: ['Surface search', 'Поиск надводных целей', 'Seeraumsuche', 'Recherche de surface', 'Búsqueda de superficie', 'Busca de superfície', 'Wyszukiwanie celów nawodnych', '対水上捜索', '해상 탐색', '對海搜索'],
  surfaceMtiSearch: ['Surface search (MTI)', 'Поиск подвижных целей (СДЦ)', 'Suche nach beweglichen Bodenzielen (MTI)', 'Recherche de cibles mobiles en surface (MTI)', 'Búsqueda de objetivos móviles de superficie (MTI)', 'Busca de alvos móveis de superfície (MTI)', 'Wyszukiwanie ruchomych celów na powierzchni (MTI)', '移動地表目標捜索（MTI）', '지표 이동 표적 탐색 (MTI)', '地表移動目標搜索（MTI）'],
  pulseLong: ['Long pulse', 'Длинный импульс', 'Langer Impuls', 'Impulsion longue', 'Pulso largo', 'Pulso longo', 'Długi impuls', '長パルス', '장펄스', '長脈衝'],
  pulseShort: ['Short pulse', 'Короткий импульс', 'Kurzer Impuls', 'Impulsion courte', 'Pulso corto', 'Pulso curto', 'Krótki impuls', '短パルス', '단펄스', '短脈衝'],
  searchRadar: ['Search radar', 'Обзорная РЛС', 'Suchradar', 'Radar de recherche', 'Radar de búsqueda', 'Radar de busca', 'Radar poszukiwawczy', '捜索レーダー', '탐색 레이더', '搜索雷達'],
  trackRadar: ['Tracking radar', 'РЛС сопровождения', 'Zielverfolgungsradar', 'Radar de poursuite', 'Radar de seguimiento', 'Radar de rastreamento', 'Radar śledzenia', '追尾レーダー', '추적 레이더', '追蹤雷達'],
  universal: ['Universal belt', 'Универсальная лента', 'Universalgurt', 'Bande universelle', 'Cinta universal', 'Cinta universal', 'Taśma uniwersalna', '汎用弾薬ベルト', '다목적 탄띠', '通用彈鏈'],
  gunPod: ['Gun pod', 'Подвесной пушечный контейнер', 'Waffenbehälter', 'Nacelle canon', 'Contenedor de cañón', 'Casulo de canhão', 'Zasobnik strzelecki', 'ガンポッド', '건포드', '機砲莢艙'],
  series: ['Series', 'Серия', 'Serie', 'Série', 'Serie', 'Série', 'Seria', 'シリーズ', '시리즈', '系列'],
  modification: ['Modification', 'Модификация', 'Modifikation', 'Modification', 'Modificación', 'Modificação', 'Modyfikacja', '改修', '개조', '改裝'],
} as const satisfies Record<string, readonly string[] & { length: typeof languages.length }>;
type Word = keyof typeof words;

export function makeDetailLanguage(language: SiteLanguage, text: (word: string) => string) {
  const zh = language === 'zh', tw = language === 'zh-TW';
  const index = language === 'zh' ? 0 : languages.indexOf(language);
  const word = (key: Word) => words[key][index];
  function radar(name: string) {
    if (zh) return radarModeText(name);
    if (name === 'ground_search' || name === 'surfaceSearch' || name === 'surfaceMtiSearch' ||
        name === 'pulseLong' || name === 'pulseShort') return word(name);
    if (name === 'pulseShortStc') return word('pulseShort') + ' (STC)';
    if (name === 'mti') return 'MTI';
    if (name === 'ranging' || name === 'track' || name === 'acquisition') return text(radarModeText(name));
    const modes: Record<string, string> = { GTMTrack: 'GTM', gtmTrack: 'GTM', GTMTwsTrack: 'GTM TWS', seaTrack: 'SEA' };
    if (Object.hasOwn(modes, name)) return modes[name] + ' · ' + text('跟踪');
    if (name === 'hprfAcm') return 'HPRF ACM';
    if (name === 'hprfVelocitySearch') return 'HPRF VS';
    return name;
  }

  function sensor(name: string) {
    if (zh) return sensorTitle(name);
    if (name === 'viking') return tw ? '維京（Viking）' : 'Viking';
    if (name === 'Phalanx Search Radar' || name === 'Phalanx Track Radar')
      return (tw ? '方陣' : 'Phalanx · ') + word(name.includes('Search') ? 'searchRadar' : 'trackRadar');
    return / (TA|TT)$/.test(name) ? name + ' · ' + word(name.endsWith(' TA') ? 'searchRadar' : 'trackRadar') : name;
  }

  function engine(name: string | null) {
    if (zh) return engineName(name);
    if (!name) return name;
    return name.replace(/ series (\d+)$/i, ' · ' + word('series') + ' $1')
      .replace(/ type (\d+)$/i, tw || language === 'ja' ? ' $1 型' : ' Type $1');
  }

  function round(name: string) {
    const display = roundName(name);
    if (zh || display === name) return display;
    const model = /^(M\d+\w*) (.+)$/.exec(display);
    const translated = text(display);
    // A dictionary alias can point to another model. Localize only the type in that case.
    if (model && (tw || !translated.replace(/М/g, 'M').split(/[^A-Z0-9]+/).includes(model[1])))
      return model[1] + ' ' + text(model[2]);
    return translated;
  }

  function turret(name: string) {
    if (!zh && !tw) return name;
    const translated = aircraftGunName(name);
    return tw ? translated.replace(/机枪/g, '機槍').replace(/机炮/g, '機砲')
      .replace(/勃朗宁/g, '白朗寧').replace(/别列津/g, '別列津') : translated;
  }

  function type(name: string) {
    if (zh) return ammoType(name);
    if (language === 'en') return name;
    return name.split('/').map(part => {
      if (part === 'AC shell') return text('榴弹') + ' (AC)';
      if (tw && part === 'SP Common') return '特種常規彈';
      if (tw && part === 'Common') return '常規彈';
      return text(ammoType(part));
    }).join('/');
  }

  function parameter(label: string, value: string) {
    if (zh) return formatLoadoutParameter(label, value);
    if (label === 'Guidance' || label === '制导方式') {
      const terms: Record<string, string> = {
        PRH: '被动雷达制导（PRH）', ARH: '主动雷达制导（ARH）', SARH: '半主动雷达制导（SARH）',
        IR: '红外', TV: '电视', Laser: '激光', IOG: '惯性导航', GNSS: '卫星导航', DL: '数据链', MITL: '人在回路',
      };
      if (!value.includes('+')) return text(parameterValue(value));
      return value.split(/\s*\+\s*/).map(code => {
        if (!Object.hasOwn(terms, code)) return text(code);
        const label = text(terms[code]);
        if (/^(IOG|GNSS|DL|MITL)$/.test(code) && !label.includes(code))
          return tw || language === 'ja' ? label + '（' + code + '）' : label + ' (' + code + ')';
        return label;
      }).join(' + ');
    }
    if (label === 'Ammunition' || label === '弹药数量') return text(formatLoadoutParameter(label, value));
    return formatLoadoutParameter(label, value, tw);
  }

  function characteristic(label: string, value: string) {
    if (label === 'Guidance' || label === 'Ammunition') return parameter(label, value);
    return characteristicValue(label, value, language);
  }

  function modification(name: string, mod: JsonObject, translated?: string) {
    if (translated && translated !== name && !/\b(?:shot|shell|ammunition belt)\b/i.test(translated)) return translated;
    if (name === 'HVAR' || name === 'HVAR/RP-3') return name + ' · ' + text('火箭弹');
    if (name === 'Gun Pod' || name === 'FFV UNI-pod') return (name === 'Gun Pod' ? '' : name + ' · ') + word('gunPod');
    if (name === 'BK 3,7 cannon') return 'BK 3,7 · ' + text('火炮');
    const belt = /^(?:Omni-purpose )?([\d.]+) mm ammunition belt( with API-T shells)?$/.exec(name);
    if (belt) return text(belt[1] + ' 毫米') + ' · ' + (belt[2] ? 'API-T ' + text('弹链') : word('universal'));
    if (name === 'R4/M HL modification') return 'R4/M HL · ' + word('modification');
    if (/\b(?:shot|shell)\b/i.test(name) && language !== 'en') {
      const gun = Array.isArray(mod.ammunition) && mod.ammunition.length === 1 ? mod.ammunition[0] as JsonObject : null;
      const belt = Array.isArray(gun?.belts) && gun.belts.length === 1 ? gun.belts[0] as JsonObject : null;
      const kind = typeof belt?.name === 'string' ? text(belt.name) : text('炮弹');
      return name.replace(/\b(?:shot|shell)\b/i, '').trim().replace(/\s+/g,' ') + ' · ' + kind;
    }
    return translated || name;
  }

  function store(value: string) {
    if (zh) return chineseWeapon(value);
    return value.split(' + ').map(part => /^(?:\d+ × )?HVAR$/.test(part)
      ? part + ' ' + text('火箭弹') : part).join(' + ');
  }
  function chineseStore(value: string) {
    const label = chineseWeapon(value);
    if (!tw) return label;
    return label.replace(/雷电-8 反辐射导弹/g, '雷電-8 反輻射導彈').replace(/HVAR 火箭弹/g, 'HVAR 火箭彈');
  }
  function protection(model: string, label: string) {
    if (zh) return label;
    if (tw) return label.replace('竞技场', '競技場').replace('铁拳', '鐵拳').replace('轻型', '輕型').replace('鸫', '鶇');
    return model === 'drozd' ? 'Drozd' : label.replace(/（[^）]+）$/, '');
  }
  return { radar, sensor, engine, turret, round, type, parameter, characteristic, modification, store, chineseStore, protection };
}

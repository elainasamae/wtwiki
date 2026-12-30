import { uiText } from '../shared/site-language';
import { ChevronDown } from 'lucide-react';
import { useVehicleNames } from '../shared/vehicle-display-names';
import { bracketed, shotText } from './pageText';
import { useEffect, useId, useMemo, useRef, useState } from 'react';

export interface PickerItem { id: string; name: string; type?: string; nation?: string; rank?: number | string }
const COUNTRIES: Record<string, string> = {
  us: '美国', germ: '德国', ussr: '苏联', uk: '英国', jp: '日本', cn: '中国', it: '意大利', fr: '法国', sw: '瑞典', il: '以色列',
};
const TYPES: Record<string, string> = {
  typeLightTank: '轻型坦克', typeMediumTank: '中型坦克', typeHeavyTank: '重型坦克', typeTankDestroyer: '坦克歼击车', typeSPAA: '防空车',
};
const country = (item: PickerItem) => item.nation ?? COUNTRIES[item.id.split('_')[0]] ?? '';
const normalize = (text: string) => text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const NATION_ORDER = Object.values(COUNTRIES);
export const ALL_NATIONS = 'all';
const RANKS = [undefined, 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII'];
const rankOf = (item: PickerItem) => String(item.rank ?? 0);

export function NationPicker({ label, items, value, onChange }: {
  label: string; items: PickerItem[]; value: string; onChange: (nation: string) => void;
}) {
  const counts = new Map<string, number>();
  for (const item of items) {
    const nation = country(item) || '其他';
    counts.set(nation, (counts.get(nation) ?? 0) + 1);
  }
  const nations = [...new Set([...NATION_ORDER, ...counts.keys()])].filter(nation => counts.has(nation));
  return <label className="shot-field"><span>{uiText(label)}</span>
    <select aria-label={uiText(label)} value={value} onChange={event => onChange(event.target.value)}>
      <option value={ALL_NATIONS}>{uiText("全部国家（").replace(/\s*[（(]$/, '')}{bracketed(items.length)}</option>
      {nations.map(nation => <option key={nation} value={nation}>{uiText(nation)}{bracketed(counts.get(nation) ?? 0)}</option>)}
    </select>
  </label>;
}

export function GroundVehiclePicker({ side, items, value, onChange }: {
  side: 'attacker' | 'target'; items: PickerItem[]; value: string; onChange: (id: string) => void;
}) {
  const attacking = side === 'attacker';
  const param = attacking ? 'aNation' : 'tNation';
  const rankParam = attacking ? 'aRank' : 'tRank', rankLabel = shotText(attacking ? 'rankLabelA' : 'rankLabel');
  const [showAll, setShowAll] = useState(() => new URLSearchParams(location.search).get(param) === ALL_NATIONS);
  const [chosenRank, setChosenRank] = useState(() => new URLSearchParams(location.search).get(rankParam) ?? '');
  const selected = items.find(item => item.id === value);
  const nation = selected ? country(selected) || '其他' : ALL_NATIONS;
  const filter = showAll ? ALL_NATIONS : nation;
  // A vehicle chosen some other way (a link, another nation) lifts a rank filter it does not fit.
  const rank = selected && chosenRank && rankOf(selected) !== chosenRank ? '' : chosenRank;
  const inNation = (item: PickerItem) => filter === ALL_NATIONS || (country(item) || '其他') === filter;
  const inRank = (item: PickerItem) => !rank || rankOf(item) === rank;
  const choices = items.filter(item => inNation(item) && inRank(item));
  const ranks = new Map<string, number>();
  for (const item of items) if (inNation(item)) ranks.set(rankOf(item), (ranks.get(rankOf(item)) ?? 0) + 1);
  function selectRank(next: string) {
    setChosenRank(next);
    const url = new URL(location.href);
    if (next) url.searchParams.set(rankParam, next);
    else url.searchParams.delete(rankParam);
    history.replaceState(history.state, '', url);
    if (next && selected && rankOf(selected) !== next) {
      const first = items.find(item => inNation(item) && rankOf(item) === next);
      if (first) onChange(first.id);
    }
  }
  function selectNation(next: string) {
    setShowAll(next === ALL_NATIONS);
    const url = new URL(location.href);
    if (next === ALL_NATIONS) url.searchParams.set(param, ALL_NATIONS);
    else url.searchParams.delete(param);
    history.replaceState(history.state, '', url);
    if (next !== ALL_NATIONS && next !== nation) {
      const there = items.filter(item => (country(item) || '其他') === next), first = there.find(inRank) ?? there[0];
      if (first) onChange(first.id);
    }
  }
  return <>
    <NationPicker label={uiText(attacking ? '攻击方国家' : '目标国家')} items={items.filter(inRank)} value={filter} onChange={selectNation} />
    <label className="shot-field"><span>{rankLabel}</span>
      <select aria-label={rankLabel} value={rank} onChange={event => selectRank(event.target.value)}>
        <option value="">{shotText('rankAll')}{bracketed([...ranks.values()].reduce((sum, count) => sum + count, 0))}</option>
        {[...ranks.keys()].sort((a, b) => (Number(a) || 99) - (Number(b) || 99)).map(key => <option key={key} value={key}>{RANKS[Number(key)] ?? uiText('其他')}{bracketed(ranks.get(key) ?? 0)}</option>)}
      </select>
    </label>
    <VehiclePicker key={filter + '|' + rank} label={uiText(attacking ? '攻击车辆' : '目标车辆')} items={choices} value={value}
      groupByNation={filter === ALL_NATIONS} onChange={onChange} />
  </>;
}

/**
 * Searchable vehicle list. Opening it shows every vehicle (the native datalist
 * filtered by the selected name and so showed only that one); typing narrows it.
 */
export function VehiclePicker({ label, items: catalogue, value, onChange, aircraft = false, groupByNation = true }: {
  aircraft?: boolean; groupByNation?: boolean; label: string; items: PickerItem[]; value?: string; onChange: (id: string) => void;
}) {
  const id = useId();
  const names = useVehicleNames();
  const items = useMemo(() => catalogue.map(item => ({ ...item, name: names.label(item.id, item.name) })), [catalogue, names]);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  // Same-named vehicles are told apart by nation, then by id as a last resort.
  const labels = useMemo(() => {
    const byName = new Map<string, number>(), byNation = new Map<string, number>();
    for (const item of items) {
      byName.set(item.name, (byName.get(item.name) ?? 0) + 1);
      const key = item.name + country(item);
      byNation.set(key, (byNation.get(key) ?? 0) + 1);
    }
    return new Map(items.map((item) => [item.id, (byName.get(item.name) ?? 0) < 2 ? item.name
      : (byNation.get(item.name + country(item)) ?? 0) < 2 ? `${item.name}（${country(item)}）` : `${item.name}（${item.id}）`]));
  }, [items]);
  const search = useMemo(() => new Map(catalogue.map(item => [item.id, normalize(`${names.searchNames(item.id, item.name)} ${country(item)} ${TYPES[item.type ?? ''] ?? ''}`)])), [catalogue, names]);
  const matches = useMemo(() => {
    const tokens = query.trim().split(/\s+/).map(normalize).filter(Boolean);
    // Use tech-tree order for browsing and to break ties between equally relevant names.
    const rank = (item: PickerItem) => { const i = NATION_ORDER.indexOf(country(item)); return i < 0 ? NATION_ORDER.length : i; };
    if (tokens.length) {
      // Names that contain the whole query ("豹2") rank above scattered token matches.
      const phrase = tokens.join('');
      const score = (item: PickerItem) => {
        const name = normalize(item.name);
        return name === phrase ? 0 : name.startsWith(phrase) ? 1 : name.includes(phrase) ? 2 : 3;
      };
      return items.filter((item) => tokens.every((token) => search.get(item.id)!.includes(token)))
        .sort((a, b) => score(a) - score(b) || rank(a) - rank(b));
    }
    return [...items].sort((a, b) => rank(a) - rank(b));
  }, [items, query, search]);
  const shown = matches;
  const grouped = groupByNation && !query.trim();
  useEffect(() => { setActive(0); }, [query]);
  useEffect(() => {
    if (open) list.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active, open]);
  function choose(item: PickerItem, keyboard = false) {
    onChange(item.id);
    setOpen(false);
    setQuery('');
    if (keyboard) input.current?.select();
    else input.current?.blur();
  }
  const selectedLabel = value ? labels.get(value) ?? '' : '';
  return (
    <div className="shot-field shot-picker">
      <label htmlFor={`${id}-input`}>{uiText(label)}</label>
      <div className="shot-picker-box">
        <input
          ref={input}
          id={`${id}-input`}
          role="combobox"
          aria-expanded={open}
          aria-controls={open ? `${id}-list` : undefined}
          aria-autocomplete="list"
          aria-activedescendant={open && shown[active] ? `${id}-${shown[active].id}` : undefined}
          value={open ? query : selectedLabel}
          placeholder={uiText(open ? (aircraft ? (groupByNation ? '搜索机型名称、编号或国家' : '搜索机型名称或编号')
            : groupByNation ? '搜索车辆名称、编号、国家或车型' : '搜索车辆名称、编号或车型') : (aircraft ? '选择机型' : '选择车辆'))}
          onFocus={() => { setOpen(true); setQuery(''); }}
          onClick={() => { if (!open) { setOpen(true); setQuery(''); } }}
          onBlur={() => setOpen(false)}
          onChange={(event) => { setQuery(event.target.value); setOpen(true); }}
          onKeyDown={(event) => {
            // Enter and arrow keys may belong to the IME candidate window.
            if (event.nativeEvent.isComposing || event.keyCode === 229) return;
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault();
              if (!open) { setQuery(''); setOpen(true); setActive(0); }
              else setActive(i => Math.max(0, Math.min(i + (event.key === 'ArrowDown' ? 1 : -1), shown.length - 1)));
            } else if (event.key === 'Enter' && open && shown[active]) {
              event.preventDefault();
              choose(shown[active], true);
            } else if (event.key === 'Escape' && open) {
              event.preventDefault();
              setOpen(false);
              setQuery('');
            }
          }}
        />
        <ChevronDown size={16} aria-hidden="true" />
      </div>
      {open && (
        <ul ref={list} id={`${id}-list`} role="listbox" className="shot-picker-list" onMouseDown={(event) => event.preventDefault()}>
          {shown.map((item, index) => [
            grouped && (index === 0 || country(shown[index - 1]) !== country(item)) &&
              <li key={`group-${item.id}`} role="presentation" className="shot-picker-group">{uiText(country(item) || '其他')}</li>,
            <li key={item.id} id={`${id}-${item.id}`} data-index={index} role="option" aria-selected={item.id === value}
              className={index === active ? 'active' : undefined} onMouseEnter={() => setActive(index)} onClick={() => choose(item)}>
              <b>{uiText(labels.get(item.id))}</b>
              <small>{uiText([groupByNation && !grouped ? country(item) : '', TYPES[item.type ?? '']].filter(Boolean).join(' · '))}</small>
            </li>,
          ])}
          {!matches.length && <li className="shot-picker-empty">{uiText(aircraft ? '没有匹配的机型' : '没有匹配的车辆')}</li>}
        </ul>
      )}
    </div>
  );
}

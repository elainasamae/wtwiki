// Index original projectile blocks without normalising or merging variant data.
export function projectileBlocks(document) {
  const result = [];
  function visit(node, path = []) {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      node.forEach((value, i) => visit(value, [...path, i]));
      return;
    }
    const tail = path.at(-1);
    const parent = path.at(-2);
    if ((['bullet', 'rocket', 'bomb', 'torpedo'].includes(tail) || (typeof tail === 'number' && parent === 'bullet')) &&
        (node.caliber !== undefined || node.mass !== undefined || node.bulletName !== undefined || node.rocket)) {
      result.push({ path, raw: node, projectile: node.rocket ?? node });
      return;
    }
    for (const [key, value] of Object.entries(node)) visit(value, [...path, key]);
  }
  visit(document);
  return result;
}

export function projectileType(value, fallback = 'unknown') {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return [...new Set(value.filter(item => typeof item === 'string'))].join(' / ') || fallback;
  return fallback;
}

// Guidance words in weapon file names (fr_500kg_aasm_500_hammer_ir / _laser / _gps) and how the
// game writes them in names ("AGM-179 JAGM-MR (红外)", "Delilah (ARM)").
const GUIDANCE_WORDS = {
  gps: ['GPS', 'GPS'], ir: ['红外', 'IR'], iir: ['红外成像', 'IIR'], tv: ['电视', 'TV'],
  laser: ['激光', 'Laser'], sal: ['半主动激光', 'SAL'], arm: ['反辐射', 'ARM'], radar: ['雷达', 'Radar'],
};
const ZH_CLASS = /\s*((?:制导|航空)?炸弹|(?:巡航|空对地|空对空|空对面|反辐射|反舰|反坦克|地对空)?导弹|火箭弹|鱼雷)$/;
const EN_CLASS = /\s+((?:guided |glide )?bombs?|(?:(?:air-to-air|air-to-ground|air-to-surface|anti-ship|anti-radiation|anti-tank|cruise|guided) )?missiles?|rockets?|torpedo(?:es)?)$/i;
const escape = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** "AASM 500 铁锤 制导炸弹" + 激光 → "AASM 500 铁锤 (激光) 制导炸弹": the word goes before the class word, like the game's names. */
function withWord(name, word, pattern) {
  if (new RegExp(`(?<![\\p{L}\\p{N}])${escape(word)}(?![\\p{L}\\p{N}])`, 'iu').test(name)) return name;
  const match = name.match(pattern);
  return match ? `${name.slice(0, match.index)} (${word}) ${match[1]}` : `${name} (${word})`;
}
const withoutWord = (name, word) => name.replace(new RegExp(`\\s*\\(${escape(word)}\\)`, 'i'), '');
const caliberPrefix = caliber => typeof caliber === 'number' && caliber >= 0.003 ? `${Number((caliber * 1000).toFixed(1))} 毫米 ` : '';
// "us_zuni_wafar_mk63" -> "US ZUNI wafar MK63", as the index spells other weapons the game leaves unnamed.
const idName = stem => (stem.replace(/^(?:\d+(?:_\d+)?(?:mm|cal)|\d+_\d+)_/i, '') || stem)
  .split('_').map(part => /\d/.test(part) || part.length <= 4 ? part.toUpperCase() : part).join(' ');

/**
 * Index entries whose weapon file has no game name, or whose guidance variants share one name, get
 * names that tell them apart. A rocket or bomb named only by calibre and type ("356 毫米 火箭弹")
 * takes the name of a sibling file that differs in the guidance word, else its id; variants of one
 * name that guide differently and differ in the guidance word of their files get the game's own name of their weapon file
 * when it differs, else that word ("AASM 500 铁锤 (红外) 制导炸弹"). Other names stay as they are.
 */
export function nameGuidedVariants(entries, typeNames = {}) {
  const stemOf = entry => entry.file.split('/').at(-1).replace(/\.blkx$/i, '');
  const variant = entry => {
    const parts = stemOf(entry).toLowerCase().split('_');
    const at = parts.findLastIndex(part => Object.hasOwn(GUIDANCE_WORDS, part));
    return at < 0 ? undefined : { words: GUIDANCE_WORDS[parts[at]], base: parts.filter((_, i) => i !== at).join('_') };
  };
  const generic = entry => ['rocket', 'bomb', 'torpedo'].includes(entry.group) && (/rocket/.test(entry.type) || !!entry.guidanceType) &&
    !!caliberPrefix(entry.caliber) && entry.type.split(' / ').some(part => typeNames[part] && entry.name === caliberPrefix(entry.caliber) + typeNames[part]);
  const result = entries.map(entry => {
    if (!generic(entry)) return entry;
    const own = variant(entry);
    const sibling = own && entries.find(other => other !== entry && !generic(other) && variant(other)?.base === own.base);
    if (!sibling) return { ...entry, name: idName(stemOf(entry)), nameEn: idName(stemOf(entry)) };
    const theirs = variant(sibling).words;
    return { ...entry,
      name: withWord(withoutWord(sibling.name, theirs[0]), own.words[0], ZH_CLASS),
      nameEn: withWord(withoutWord(sibling.nameEn, theirs[1]), own.words[1], EN_CLASS) };
  });
  const byName = new Map();
  result.forEach((entry, i) => (byName.get(entry.name) ?? byName.set(entry.name, []).get(entry.name)).push(i));
  for (const group of byName.values()) {
    // Only variants that really guide differently: launchers of one missile keep its one name.
    if (group.length < 2 || new Set(group.map(i => result[i].guidanceType)).size < 2 ||
      new Set(group.map(i => variant(result[i])?.words[1])).size < 2) continue;
    for (const i of group) {
      const entry = result[i], words = variant(entry)?.words;
      if (!words) continue;
      const prefix = entry.name.match(/^[\d.]+ 毫米 /)?.[0] ?? '';
      const ownName = /\p{Script=Han}/u.test(entry.weapon) && prefix + entry.weapon !== entry.name &&
        group.every(j => j === i || result[j].weapon !== entry.weapon) ? prefix + entry.weapon : undefined;
      result[i] = { ...entry, name: ownName ?? withWord(entry.name, words[0], ZH_CLASS), nameEn: withWord(entry.nameEn, words[1], EN_CLASS) };
    }
  }
  return result;
}

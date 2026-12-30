import type { vehicleDisplayNames } from '../shared/vehicle-display-names';

type Names = ReturnType<typeof vehicleDisplayNames>;
type Listing = { name: string; type: string | null; icon: string | null };
const iconAliases: Record<string, string> = {
  firos_resized: 'it_fiat_6614_firos',
  jp_armoredcruiser_kurama_4: 'jp_armoredcruiser_kurama',
  ussr_su_76m_5st_kav_corps_reworkerd: 'ussr_su_76m_5st_kav_corps',
};

// The game names these Tigers 虎, 东线虎, …; players look for all of them as 虎式.
const calledTiger = (id: string) => (/pzkpfw_vi_ausf_(?:e|h1)_tiger/.test(id) ? ' 虎式' : '');

/**
 * What a search also finds a skin or an attachment by. Those made by players have an English name on every page
 * ("Leopard 2A6 '100' National Training Center"): the vehicle it starts with adds its names in the page's data (豹 2A6).
 */
export function marketItemSearchNames(item: Listing, names: Names) {
  if (item.type !== 'skin' && item.type !== 'attachable') return undefined;
  const words = item.name.trim().split(/\s+/);
  for (let count = Math.min(words.length, 8); count > 0; count--) {
    const units = names.unitsNamed(words.slice(0, count).join(' ').replace(/[,;:]+$/, ''));
    if (units.length) return units.map((id) => names.searchNames(id, '') + calledTiger(id)).join(' ');
  }
  return undefined;
}

export function marketVehicleName(item: Listing, names: Names) {
  if (!['tank', 'aircraft', 'helicopter', 'ship'].includes(item.type ?? '')) return null;
  const icon = item.icon?.match(/^https:\/\/static-ggc\.gaijin\.net\/units\/([\w-]+)\.png(?:\?|$)/i)?.[1].toLowerCase();
  if (!icon) return null;
  for (const id of [icon, iconAliases[icon] ?? icon.replace(/(?:_improved)+$/, '')]) {
    const name = names.label(id, '');
    if (name) return {
      name: name + (item.name.match(/（[^（）]+）$/)?.[0] ?? ''),
      // The market's own name and the vehicle's names in the site's languages; not the game's internal id.
      searchNames: [item.name, ...names.nameList(id), ...(calledTiger(id) ? ['虎式'] : [])],
      units: [id],
    };
  }
  return null;
}

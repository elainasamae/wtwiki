// Stable IDs keep the example and the HTML model preload independent of catalogue order and language.
export const DEFAULT_TARGET = 'germ_leopard_2a6';
export const DEFAULT_ATTACKER = 'ussr_t_90m_2020';

export const modern = (vehicle: { rank?: number }) => (vehicle.rank ?? 0) >= 7;

// Prefer an available model, then break ties by stable ID, independent of locale or list order.
export function resolveVehicle(items: readonly { id: string }[], requested: string, preferred: string,
  models?: Record<string, string>) {
  if (!items.length) throw new Error('No eligible vehicles');
  if (requested && items.some(item => item.id === requested)) return { id: requested, substituted: false };
  const available = models ? items.filter(item => Object.hasOwn(models, item.id)) : items;
  const candidates = available.length ? available : items;
  const id = candidates.some(item => item.id === preferred) ? preferred
    : candidates.reduce((first, item) => item.id < first ? item.id : first, candidates[0].id);
  return { id, substituted: !!requested || id !== preferred };
}

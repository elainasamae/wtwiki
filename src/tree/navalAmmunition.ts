import type { JsonObject } from './types';

/** Keep the naval card and API shape for both Wiki groups and flat game extracts. */
export function navalAmmunition(data: JsonObject | null): JsonObject | null {
  if (!data || data.naval || !Array.isArray(data.weapons) || !Array.isArray(data.ammunition)) return data;
  const weapons = data.weapons as JsonObject[];
  const rounds = data.ammunition as JsonObject[];
  if (rounds.some((round) => typeof round.weapon_index !== 'number' || !weapons[round.weapon_index])) return data;
  return {
    ...data,
    naval: true,
    weapons: weapons.map((gun, index) => ({
      ...gun,
      role: gun.role === 'main' ? 'primary' : gun.role,
      weapon: gun.name,
      weapon_zh: gun.name_zh ?? gun.name,
      ammunition_count: gun.ammunition,
      ammunition: rounds.filter((round) => round.weapon_index === index),
    })),
  };
}

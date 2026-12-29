/** Gaijin sells in 1/10000 GJN. Round up at that precision, then discard sub-cent remainders per unit. */
export function proceeds(price: number | null, feeBps: number | null | undefined) {
  if (price == null || !Number.isFinite(price) || price < 0 || feeBps == null ||
      !Number.isInteger(feeBps) || feeBps < 0 || feeBps >= 10000) return null;
  const units = Math.round(price * 10000);
  return Math.floor(Math.ceil(units * (10000 - feeBps) / 10000) / 100) / 100;
}

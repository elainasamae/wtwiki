// Both pages consume the server's premium catalogue (GE and packs), never the MBT table.
export const PREMIUM_MIN_GAMES = 30;
export const premiumRating = (br: number | null) => br != null && Number.isFinite(br) && br >= 11.7;
export const rankingFeed = '/stats/nation-winrates.json';

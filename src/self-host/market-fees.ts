type Lookup = (action: string, params: Record<string, string | number>, signal: AbortSignal) => Promise<any>;

/** Read the exchange fee and this asset's publisher fee. Never submit an offer. */
export function marketFees(call: Lookup, readClass: Lookup) {
  const fees = new Map<number, { until: number; value: Promise<number | null> }>();
  let base: { until: number; value: Promise<number> } | undefined;
  let pending = 0;
  let next = 0;
  const valid = (x: unknown): x is number => typeof x === 'number' && x >= 0 && x < 1;
  async function lookup(appid: number, hash: string) {
    const signal = AbortSignal.timeout(4000);
    if (!base || base.until <= Date.now()) {
      base = { until: Date.now() + 3600000, value: call('cln_market_info', {language:'en_US'}, signal)
        .then(x => { if (!valid(x.marketFee)) throw Error(); return x.marketFee as number; })
        .catch(() => { base = undefined; throw Error(); }) };
    }
    const market = await base.value;
    const fields = (await call('cln_market_get_asset_class', {appid, name:hash}, signal)).asset_class;
    if (!Array.isArray(fields) || !fields.length || fields.length > 32) return null;
    const params: Record<string, string | number> = {appid, language:'en_US', class_count:fields.length};
    fields.forEach(({name,value},i) => {
      params['class_name'+i] = name;
      params['class_value'+i] = value;
    });
    const rate = (await readClass('GetAssetClassInfo', params, signal)).asset?.market_fee;
    return valid(rate) && market + rate < 1 ? Math.round((market + rate) * 10000) : null;
  }
  return (id: number, appid: number, hash: string) => {
    const old = fees.get(id), now = Date.now();
    if (old && old.until > now) return old.value;
    if (pending >= 4 || now < next) return Promise.resolve(null);
    pending++;
    next = now + 120;
    const item = { until: now + 6 * 3600000, value: lookup(appid, hash).catch(() => null)
      .then(rate => { if (rate === null) item.until = Date.now() + 30000; return rate; })
      .finally(() => { pending--; }) };
    fees.set(id, item);
    return item.value;
  };
}

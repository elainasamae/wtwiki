// Writes binary DataBlocks (FAT and BBF3) for the tests, after the engine's own writers
// (blk_writeBBF3.cpp, obsolete_hashNameMap.cpp, le2be.h).
export type Value = string | number | boolean | bigint | Block | (string | Block)[];
export type Block = { [name: string]: Value };
type Field = [string, string | number | boolean | bigint];

const split = (block: Block) => {
  const fields: Field[] = [], children: [string, Block][] = [];
  for (const [name, value] of Object.entries(block))
    for (const one of Array.isArray(value) ? value : [value])
      if (typeof one === 'object') children.push([name, one]);
      else fields.push([name, one]);
  return { fields, children };
};
const type = (value: Field[1]) => (typeof value === 'string' ? 1 : typeof value === 'bigint' ? 12 : typeof value === 'boolean' ? 9 : Number.isInteger(value) ? 2 : 3);
const le = (bytes: number, write: (view: DataView) => void) => {
  const view = new DataView(new ArrayBuffer(bytes));
  write(view);
  return Buffer.from(view.buffer);
};
const u16 = (value: number) => le(2, (view) => view.setUint16(0, value, true));
const u32 = (value: number) => le(4, (view) => view.setUint32(0, value >>> 0, true));
const plain = (value: Field[1]) =>
  typeof value === 'bigint' ? le(8, (view) => view.setBigInt64(0, value, true))
    : type(value) === 3 ? le(4, (view) => view.setFloat32(0, value as number, true))
    : le(4, (view) => view.setInt32(0, Number(value), true));

export function fat(root: Block) {
  const leb = (value: number) => {
    const out = [];
    for (; value > 127; value = Math.floor(value / 128)) out.push((value & 127) | 128);
    return Buffer.from([...out, value]);
  };
  const names = new Map<string, number>([['__root__', 0]]);
  const id = (name: string) => names.get(name) ?? (names.set(name, names.size), names.size - 1);
  // Blocks stand breadth-first, so that the children of each are neighbours.
  const blocks = [{ name: '', ...split(root) }], heads: Buffer[] = [], params: Buffer[] = [], payload: Buffer[] = [];
  let size = 0;
  for (let at = 0; at < blocks.length; at++) {
    const { name, fields, children } = blocks[at];
    heads.push(leb(at ? id(name) + 1 : 0), leb(fields.length), leb(children.length), ...(children.length ? [leb(blocks.length)] : []));
    for (const [key, value] of fields) {
      let slot = plain(value);
      if (type(value) === 1 || type(value) === 12) {
        const data = type(value) === 1 ? Buffer.from(`${value}\0`) : slot;
        slot = u32(size);
        payload.push(data);
        size += data.length;
      }
      params.push(u32(id(key) + type(value) * 2 ** 24), slot);
    }
    for (const [key, block] of children) blocks.push({ name: key, ...split(block) });
  }
  const table = Buffer.from([...names.keys()].map((name) => `${name}\0`).join(''));
  return new Uint8Array(Buffer.concat([Buffer.from([1]), leb(names.size), leb(table.length), table,
    leb(blocks.length), leb(params.length / 2), leb(size), ...payload, ...params, ...heads]));
}

export function bbf3(root: Block, buckets = 4) {
  const names: string[] = [], strings: string[] = [];
  const collect = (block: Block) => {
    const { fields, children } = split(block);
    for (const [name, value] of fields) { names.push(name); if (typeof value === 'string') strings.push(value); }
    for (const [name, one] of children) { names.push(name); collect(one); }
  };
  collect(root);
  const text = (value: string) => {
    const data = Buffer.from(value);
    return Buffer.concat([data.length < 0x80 ? Buffer.from([data.length]) : Buffer.from([0x80 | (data.length >> 8), data.length & 255]), data]);
  };
  const storage = (count: number) => (count >= 0x100 ? 2 : count ? 1 : 0);
  const amount = (count: number) => (storage(count) === 2 ? u16(count) : Buffer.from(count ? [count] : []));
  const padded = (data: Buffer) => Buffer.concat([data, Buffer.alloc((4 - (data.length % 4)) % 4)]);
  const hash = (name: string) => [...Buffer.from(name)].reduce((sum, byte) => (Math.imul(sum, 33) + byte) >>> 0, 5381) % buckets;
  const table: string[][] = Array.from({ length: buckets }, () => []);
  for (const name of new Set(names)) table[hash(name)].push(name);
  const id = (name: string) => table[hash(name)].indexOf(name) * buckets + hash(name);
  const ordered = table.flat(), pool = [...new Set(strings)], page = Buffer.concat(pool.map(text));
  const write = (block: Block): Buffer => {
    const { fields, children } = split(block);
    return Buffer.concat([u16(fields.length), u16(children.length),
      ...fields.map(([name, value]) => u32(id(name) + type(value) * 2 ** 24 + (value === true ? 2 ** 31 : 0))),
      ...fields.flatMap(([, value]) => (typeof value === 'boolean' ? [] : [typeof value === 'string' ? u32(pool.indexOf(value)) : plain(value)])),
      ...children.flatMap(([name, one]) => [u32(id(name)), write(one)])]);
  };
  const body = Buffer.concat([
    padded(Buffer.concat([u16(buckets | (storage(ordered.length) << 14)), amount(ordered.length), ...ordered.map(text)])),
    u32(page.length + storage(pool.length) * 2 ** 30), ...(pool.length ? [padded(Buffer.concat([amount(pool.length), page]))] : []),
    write(root)]);
  return new Uint8Array(Buffer.concat([Buffer.from('\0BBF'), u32(3), u32(body.length), body]));
}

// The binary DataBlock answers of Gaijin's char servers: FAT (first byte 1), read by the reader of the replay
// results, and the older BBF3 ("\0BBF", version 3), after the open DagorEngine source
// (prog/engine/ioSys/dataBlock/blk_readBBF3.cpp, prog/engine/sharedInclude/util/le2be.h).
// Vectors, matrices and colors are skipped: the site needs none of them.
import { decodeResultsBlk, type BlkLimits, type ResultBlock } from '../replays/results-blk';

export type DataBlock = ResultBlock;

// A profile holds one block per vehicle and mode and one per award: more than a replay's results.
const LIMITS: BlkLimits = { bytes: 4_000_000, names: 65_536, blocks: 131_072, fields: 1_000_000, repeated: true };
const MAX_DEPTH = 64;
/** Bytes of each value type (blk_shared.h); strings, whole numbers and booleans are read on their own. */
const SIZES: Record<number, number> = { 4: 8, 5: 12, 6: 16, 7: 8, 8: 12, 10: 4, 11: 48, 13: 16 };
const decoder = new TextDecoder('utf-8', { fatal: true });

export function isDataBlock(bytes: Uint8Array) {
  return bytes[0] === 1 || isBbf3(bytes);
}
const isBbf3 = (bytes: Uint8Array) => bytes[0] === 0 && bytes[1] === 0x42 && bytes[2] === 0x42 && bytes[3] === 0x46 && bytes[4] === 3 && bytes[5] === 0;

export function decodeDataBlock(bytes: Uint8Array): DataBlock {
  return isBbf3(bytes) ? decodeBbf3(bytes) : decodeResultsBlk(bytes, LIMITS);
}

function decodeBbf3(bytes: Uint8Array): DataBlock {
  if (bytes.length > LIMITS.bytes) throw new Error('INVALID_DATA_BLOCK');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let cursor = 12;
  const skip = (length: number) => {
    const at = cursor;
    if (at + length > bytes.length) throw new Error('INVALID_DATA_BLOCK');
    cursor += length;
    return at;
  };
  const u16 = () => view.getUint16(skip(2), true);
  const u32 = () => view.getUint32(skip(4), true);
  // One, two or four bytes, by the storage type in the two top bits of the word before.
  const count = (type: number) => (type === 3 ? u32() : type === 2 ? u16() : type === 1 ? bytes[skip(1)] : 0);
  const text = () => {
    const first = bytes[skip(1)];
    const length = first < 0x80 ? first
      : (first & 0xc0) === 0x80 ? ((first & 0x3f) << 8) | bytes[skip(1)]
      : ((first & 0x3f) << 16) | (bytes[skip(1)] << 8) | bytes[skip(1)];
    return bytes.subarray(skip(length), cursor);
  };
  // The tables are padded to four bytes, counted from their own start; both start on such a boundary.
  const align = () => skip((4 - (cursor % 4)) % 4);

  // Names stand in the order of their hash buckets; a name's id is its place in the bucket × buckets + bucket.
  const names = new Map<number, string>();
  const word = u16();
  if (word >> 14) {
    const total = count(word >> 14);
    const buckets = word & 0x3fff;
    if (total > LIMITS.names || !buckets || buckets & (buckets - 1)) throw new Error('INVALID_DATA_BLOCK');
    const used = new Uint32Array(buckets);
    for (let index = 0; index < total; index++) {
      const name = text();
      let hash = 5381;
      for (const byte of name) hash = (Math.imul(hash, 33) + byte) >>> 0;
      const bucket = hash % buckets;
      names.set(used[bucket]++ * buckets + bucket, decoder.decode(name));
    }
  }
  align();

  const strings: string[] = [];
  const header = u32();
  if (header) {
    const total = count(header >>> 30), end = cursor + (header & 0x3fffffff);
    if (total > LIMITS.fields) throw new Error('INVALID_DATA_BLOCK');
    for (let index = 0; index < total; index++) strings.push(decoder.decode(text()));
    if (cursor !== end) throw new Error('INVALID_DATA_BLOCK');
    align();
  }

  let blocks = 0, fields = 0;
  function read(name: string, depth: number): DataBlock {
    const fieldCount = u16(), blockCount = u16();
    fields += fieldCount;
    blocks += blockCount;
    if (depth > MAX_DEPTH || blocks > LIMITS.blocks || fields > LIMITS.fields) throw new Error('INVALID_DATA_BLOCK');
    const block: DataBlock = { name, fields: new Map(), children: [] };
    const heads = Array.from({ length: fieldCount }, u32);
    for (const head of heads) {
      const key = names.get(head & 0xffffff), type = (head >>> 24) & 0x7f;
      let value: string | number | boolean | undefined;
      if (type === 9) value = head >>> 31 === 1;
      else if (type === 1) value = strings[u32()];
      else if (type === 2) value = view.getInt32(skip(4), true);
      else if (type === 3) value = view.getFloat32(skip(4), true);
      else if (type === 12) value = view.getBigInt64(skip(8), true).toString();
      else if (SIZES[type]) skip(SIZES[type]);
      else throw new Error('INVALID_DATA_BLOCK');
      if (key === undefined || (type === 1 && value === undefined)) throw new Error('INVALID_DATA_BLOCK');
      if (value !== undefined && !block.fields.has(key)) block.fields.set(key, value);
    }
    for (let index = 0; index < blockCount; index++) {
      const key = names.get(u32());
      if (key === undefined) throw new Error('INVALID_DATA_BLOCK');
      block.children.push(read(key, depth + 1));
    }
    return block;
  }
  return read('', 0);
}

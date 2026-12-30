import { say } from './studio';

export const MiB = 1024 * 1024;
export const leaf = (path: string) => path.replace(/\\/g, '/').split('/').pop()!.toLowerCase();
export type Entry = Pick<Blob, 'size' | 'stream'>;
export type Source = Map<string, Entry>;
const invalid = () => Error(say('无法读取此涂装包，请检查 ZIP 和文件格式。', 'Cannot read this skin. Check the ZIP and file formats.'));

/** Only index the directory. A small archive can contain several 256 MiB bitmaps.
 * Keep file data on disk until the vehicle and its BLK have selected a texture. */
async function indexZip(zip: File, add: (name: string, entry: Entry) => void) {
  if (zip.size > 256 * MiB) throw Error(say('涂装 ZIP 超过 256 MiB，请选择解压后的单套文件夹。',
    'ZIP exceeds 256 MiB. Select an extracted skin folder.'));
  const tail = new DataView(await zip.slice(Math.max(0, zip.size - 65557)).arrayBuffer());
  let end = tail.byteLength - 22;
  while (end >= 0 && (tail.getUint32(end, true) !== 0x06054b50 ||
    end + 22 + tail.getUint16(end + 20, true) !== tail.byteLength)) end--;
  if (end < 0 || tail.getUint32(end + 4, true)) throw invalid();
  const count = tail.getUint16(end + 10, true), length = tail.getUint32(end + 12, true);
  const start = tail.getUint32(end + 16, true);
  if (count > 4096 || length > 4 * MiB || start + length > zip.size) throw invalid();
  const dir = new DataView(await zip.slice(start, start + length).arrayBuffer());
  const utf8 = new TextDecoder();
  for (let i = 0, p = 0; i < count; i++) {
    if (p + 46 > length || dir.getUint32(p, true) !== 0x02014b50) throw invalid();
    const flags = dir.getUint16(p + 8, true), method = dir.getUint16(p + 10, true);
    const compressed = dir.getUint32(p + 20, true), size = dir.getUint32(p + 24, true);
    const n = dir.getUint16(p + 28, true), local = dir.getUint32(p + 42, true);
    const next = p + 46 + n + dir.getUint16(p + 30, true) + dir.getUint16(p + 32, true);
    if (next > length || local + 30 > start) throw invalid();
    const name = utf8.decode(new Uint8Array(dir.buffer, p + 46, n));
    p = next;
    if (!/\.(blk|dds|tga|png|jpe?g)$/i.test(name) || /(?:^|[\\/])(__MACOSX|\.{1,2})[\\/]/i.test(name)) continue;
    if ((flags & 1) || (method !== 0 && method !== 8)) {
      throw Error(say('请先解压加密或特殊压缩格式的涂装包。', 'Extract encrypted or non-standard ZIP files first.'));
    }
    const hdr = new DataView(await zip.slice(local, local + 30).arrayBuffer());
    if (hdr.getUint32(0, true) !== 0x04034b50 || hdr.getUint16(8, true) !== method) throw invalid();
    const offset = local + 30 + hdr.getUint16(26, true) + hdr.getUint16(28, true);
    if (offset + compressed > start || (!method && compressed !== size)) throw invalid();
    const blob = zip.slice(offset, offset + compressed);
    add(name, {
      size,
      stream() {
        if (!method) return blob.stream();
        return blob.stream().pipeThrough(new DecompressionStream('deflate-raw'));
      },
    });
  }
}

export async function userFiles(files: File[], vehicle?: string): Promise<Source> {
  // Keep the directory until the vehicle BLK is known. Many WT Live packs have
  // one folder per group of vehicles, each with its own copy of camo_green.tga.
  const groups = new Map<string, { dir: string; entry: Entry }[]>();
  let metadata = 0;
  let count = 0;
  function add(path: string, entry: Entry) {
    const name = leaf(path);
    if (!/\.(blk|dds|tga|png|jpe?g)$/i.test(name)) return;
    if (name.endsWith('.blk') && (entry.size > MiB || (metadata += entry.size) > 4 * MiB)) throw invalid();
    if (++count > 4096) throw invalid();
    const normalized = path.replace(/\\/g, '/');
    const dir = normalized.slice(0, normalized.lastIndexOf('/') + 1).toLowerCase();
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name)!.push({ dir, entry });
  }
  if (files.length === 1 && /\.zip$/i.test(files[0].name)) await indexZip(files[0], add);
  else for (const file of files) add(file.webkitRelativePath || file.name, file);
  const entries: Source = new Map();
  const own = vehicle ? vehicle.toLowerCase() + '.blk' : '';
  const configs = groups.get(own);
  const selected = configs?.length === 1 ? configs[0].dir : undefined;
  const otherSkins = new Set<string>();
  if (selected !== undefined) for (const [name, group] of groups) {
    if (name.endsWith('.blk') && name !== own) {
      for (const { dir } of group) if (!selected.startsWith(dir)) otherSkins.add(dir);
    }
  }
  let budget = 256 * MiB;
  for (const [name, group] of groups) {
    if (configs && name.endsWith('.blk') && name !== own) continue;
    const local = group.filter(f => f.dir === selected);
    const choices = local.length ? local : group.filter(f => !otherSkins.has(f.dir));
    if (!choices.length) continue;
    const first = choices[0];
    for (const other of choices.slice(1)) {
      // Never pick an arbitrary variant. Compare decompressed bytes in bounded
      // chunks when the BLK directory alone cannot resolve the name.
      if (first.dir === other.dir || first.entry.size !== other.entry.size ||
          (budget -= first.entry.size * 2) < 0 || !(await identical(first.entry, other.entry))) {
        throw Error(say('文件重名，请选择单套涂装的子文件夹。', 'Duplicate names. Select a single skin subfolder.') + ' ' + name);
      }
    }
    entries.set(name, first.entry);
  }
  return entries;
}

async function identical(left: Entry, right: Entry) {
  const a = new SkinReader(left), b = new SkinReader(right);
  try {
    const x = new Uint8Array(65536), y = new Uint8Array(65536);
    for (let bytes = left.size; bytes > 0; bytes -= x.length) {
      const n = Math.min(bytes, x.length);
      await a.read(x.subarray(0, n));
      await b.read(y.subarray(0, n));
      for (let i = 0; i < n; i++) if (x[i] !== y[i]) return false;
    }
    return true;
  } finally {
    await Promise.all([a.close(), b.close()]);
  }
}

/** Read only the requested rows, with a hard bound even if the archive lies about its size. */
export class SkinReader {
  private reader;
  private chunk: Uint8Array = new Uint8Array();
  private offset = 0;
  private remaining;
  constructor(file: Entry) {
    this.remaining = file.size;
    this.reader = file.stream().getReader();
  }
  async read(out: Uint8Array) {
    if (out.length > this.remaining) throw invalid();
    this.remaining -= out.length;
    let at = 0;
    while (at < out.length) {
      if (this.offset === this.chunk.length) {
        const item = await this.reader.read();
        if (item.done) throw invalid();
        this.chunk = item.value;
        this.offset = 0;
      }
      const n = Math.min(out.length - at, this.chunk.length - this.offset);
      out.set(this.chunk.subarray(this.offset, this.offset + n), at);
      this.offset += n;
      at += n;
    }
    return out;
  }
  async close() {
    await this.reader.cancel().catch(() => {});
  }
}

export async function configText(file: Entry) {
  if (file.size > MiB) throw invalid();
  const reader = new SkinReader(file);
  try {
    return new TextDecoder().decode(await reader.read(new Uint8Array(file.size)));
  } finally {
    await reader.close();
  }
}

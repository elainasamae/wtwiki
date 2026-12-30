import * as T from 'three';
import { MiB, SkinReader, type Entry } from './skin-archive';
import { say } from './studio';

const invalid = () => Error(say('贴图格式不受支持或数据不完整。', 'Unsupported or incomplete texture.'));
const sizeError = () => Error(say('单张贴图上限为 8192 × 8192。', 'Maximum texture dimensions are 8192 × 8192.'));

function dimensions(w: number, h: number, max: number) {
  if (!w || !h || !(max >= 1)) throw invalid();
  if (w > 8192 || h > 8192) throw sizeError();
  let step = 1;
  while (Math.max(w, h) > max * step) step *= 2;
  return { width: Math.ceil(w / step), height: Math.ceil(h / step), step };
}

// Decode a strip of four rows of BC1/2/3 directly. Many WT Live DDS files have no
// mip levels, so selecting a smaller mip alone cannot handle 8K or guarantee filtering.
function dxtStrip(w: number, kind: number) {
  const block = kind === 1 ? 8 : 16;
  const input = new Uint8Array(Math.ceil(w / 4) * block);
  const bytes = new DataView(input.buffer);
  const colors = new Uint8Array(16);
  const alpha = new Uint8Array(8);
  function decode(out: Uint8Array) {
    for (let p = 0, x = 0; p < input.length; p += block, x += 4) {
      const at = p + block - 8;
      const a = bytes.getUint16(at, true), b = bytes.getUint16(at + 2, true);
      const short = kind === 1 && a <= b;
      for (let i = 0; i < 2; i++) {
        const rgb = i ? b : a;
        colors[i * 4] = Math.round((rgb >> 11) * 255 / 31);
        colors[i * 4 + 1] = Math.round(((rgb >> 5) & 63) * 255 / 63);
        colors[i * 4 + 2] = Math.round((rgb & 31) * 255 / 31);
      }
      for (let c = 0; c < 3; c++) {
        const u = colors[c], v = colors[c + 4];
        colors[c + 8] = short ? (u + v) / 2 : (2 * u + v) / 3;
        colors[c + 12] = short ? 0 : (u + 2 * v) / 3;
      }
      if (kind === 5) {
        alpha[0] = input[p];
        alpha[1] = input[p + 1];
        const n = alpha[0] > alpha[1] ? 7 : 5;
        alpha[6] = 0;
        alpha[7] = 255;
        for (let k = 1; k < n; k++) alpha[k + 1] = ((n - k) * alpha[0] + k * alpha[1]) / n;
      }
      let indices = bytes.getUint32(at + 4, true);
      for (let j = 0; j < 16; j++, indices >>>= 2) {
        const col = x + (j & 3);
        if (col >= w) continue;
        const to = ((j >> 2) * w + col) * 4, from = (indices & 3) * 4;
        out[to] = colors[from];
        out[to + 1] = colors[from + 1];
        out[to + 2] = colors[from + 2];
        if (kind === 5) {
          const bits = j * 3;
          out[to + 3] = alpha[(bytes.getUint16(p + 2 + (bits >> 3), true) >> (bits & 7)) & 7];
        } else if (kind === 3) {
          out[to + 3] = ((input[p + (j >> 1)] >> ((j & 1) * 4)) & 15) * 17;
        } else out[to + 3] = short && from === 12 ? 0 : 255;
      }
    }
  }
  return { input, decode };
}

// TGA packets can cross scan lines. Only keep a small window of compressed input.
function tgaPackets(reader: SkinReader, length: number, stride: number) {
  let count = 0, run = false, at = 0, end = 0;
  const block = new Uint8Array(65536 + 520);
  const pixel = new Uint8Array(stride);
  return async (out: Uint8Array) => {
    let dst = 0;
    while (dst < out.length) {
      if (end - at < 513 && length) {
        block.copyWithin(0, at, end);
        end -= at;
        at = 0;
        const n = Math.min(length, 65536);
        await reader.read(block.subarray(end, end + n));
        length -= n;
        end += n;
      }
      if (!count) {
        if (at >= end) throw invalid();
        const tag = block[at++];
        count = (tag & 127) + 1;
        run = !!(tag & 128);
        if (at + (run ? 1 : count) * stride > end) throw invalid();
        if (run) {
          for (let i = 0; i < stride; i++) pixel[i] = block[at++];
        }
      }
      const n = Math.min(count, (out.length - dst) / stride);
      if (run) {
        for (let i = 0; i < n; i++, dst += stride) out.set(pixel, dst);
      } else {
        out.set(block.subarray(at, at + n * stride), dst);
        at += n * stride;
        dst += n * stride;
      }
      count -= n;
    }
  };
}

// Keep device-compressed formats on the GPU. Skip large levels when the DDS
// includes a smaller mip, without allocating a buffer for the skipped pixels.
async function compressedLevel(reader: SkinReader, w: number, h: number, levels: number,
  max: number, format: T.CompressedPixelFormat) {
  const original = Math.max(w, h);
  const block = format === T.RGB_ETC1_Format ? 8 : 16;
  for (let level = 0; level < Math.max(1, levels); level++) {
    const bytes = Math.ceil(w / 4) * Math.ceil(h / 4) * block;
    if (Math.max(w, h) <= max) {
      const data = await reader.read(new Uint8Array(bytes));
      return { width: w, height: h, original, data, format };
    }
    if (level + 1 >= levels) break;
    const skip = new Uint8Array(65536);
    for (let pos = 0; pos < bytes; pos += skip.length) await reader.read(skip.subarray(0, bytes - pos));
    w = Math.max(1, w >> 1);
    h = Math.max(1, h >> 1);
  }
  throw Error(say('DDS 缺少适合预览的较低分辨率层级。', 'No smaller DDS mip level fits this preview.'));
}

/** Uncompressed output is top down. Read only the rows needed for this preview. */
export async function readBitmap(file: Entry, dds: boolean, max: number) {
  const reader = new SkinReader(file);
  try {
    const header = new DataView((await reader.read(new Uint8Array(dds ? 128 : 18))).buffer);
    const u32 = (i: number) => header.getUint32(i, true);
    const w = dds ? u32(16) : header.getUint16(12, true);
    const h = dds ? u32(12) : header.getUint16(14, true);
    const { width, height, step } = dimensions(w, h, max);
    let stride = 4, blueFirst = true, flipX = false, flipY = false, kind = 0;
    let packets: ReturnType<typeof tgaPackets> | undefined;
    if (dds) {
      if (u32(0) !== 0x20534444 || u32(4) !== 124 || u32(112) & 0x200200 || u32(28) > 16) throw invalid();
      if (u32(80) & 4) {
        const four = String.fromCharCode(...new Uint8Array(header.buffer, 84, 4));
        if (four === 'DX10') {
          const dx = new DataView((await reader.read(new Uint8Array(20))).buffer);
          if (dx.getUint32(4, true) !== 3 || dx.getUint32(12, true) !== 1 || dx.getUint32(8, true) & 4) throw invalid();
          const fmt = dx.getUint32(0, true);
          if ([95, 96, 98, 99].includes(fmt)) {
            const format = fmt === 95 ? T.RGB_BPTC_UNSIGNED_Format :
              fmt === 96 ? T.RGB_BPTC_SIGNED_Format : T.RGBA_BPTC_Format;
            return await compressedLevel(reader, w, h, u32(28), max, format);
          }
          if ([28, 29, 87, 91].includes(fmt)) blueFirst = fmt >= 87;
          else if ([71, 72, 74, 75, 77, 78].includes(fmt)) kind = fmt <= 72 ? 1 : fmt <= 75 ? 3 : 5;
          else throw Error(say('暂不支持 DDS DXGI 格式 ', 'Unsupported DDS DXGI format ') + fmt);
        } else if (four === 'ETC1') return await compressedLevel(reader, w, h, u32(28), max, T.RGB_ETC1_Format);
        else if (/^DXT[135]$/.test(four)) kind = Number(four[3]);
        else throw invalid();
      } else {
        stride = u32(88) / 8;
        blueFirst = u32(92) === 0xff0000;
        if (![3, 4].includes(stride) || u32(96) !== 0xff00 || u32(100) !== (blueFirst ? 255 : 0xff0000) ||
          (!blueFirst && u32(92) !== 255)) throw invalid();
      }
    } else {
      stride = header.getUint8(16) / 8;
      const type = header.getUint8(2), skip = header.getUint8(0);
      if (![2, 10].includes(type) || ![3, 4].includes(stride) || header.getUint8(1)) throw invalid();
      flipY = !(header.getUint8(17) & 32);
      flipX = !!(header.getUint8(17) & 16);
      if (skip) await reader.read(new Uint8Array(skip));
      if (type === 10) packets = tgaPackets(reader, file.size - 18 - skip, stride);
    }
    const dxt = kind ? dxtStrip(w, kind) : undefined;
    const raw = new Uint8Array(stride * w);
    const rgba = new Uint8Array((dxt ? 4 : 1) * w * 4);
    const data = new Uint8Array(width * height * 4);
    const sums = new Uint32Array(width * 4);
    for (let y = 0; y < h; y++) {
      if (dxt) {
        if (!(y & 3)) {
          await reader.read(dxt.input);
          dxt.decode(rgba);
        }
      } else {
        if (packets) await packets(raw);
        else await reader.read(raw);
        for (let x = 0, i = 0; x < w; x++, i += stride) {
          const to = (flipX ? w - 1 - x : x) * 4;
          rgba[to] = raw[i + (blueFirst ? 2 : 0)];
          rgba[to + 1] = raw[i + 1];
          rgba[to + 2] = raw[i + (blueFirst ? 0 : 2)];
          rgba[to + 3] = stride === 4 ? raw[i + 3] : 255;
        }
      }
      const off = dxt ? (y & 3) * w * 4 : 0;
      const row = Math.floor(y / step);
      const dest = (flipY ? height - 1 - row : row) * width * 4;
      if (step === 1) data.set(rgba.subarray(off, off + w * 4), dest);
      else {
        for (let x = 0; x < w; x++) {
          const k = Math.floor(x / step) * 4;
          for (let c = 0; c < 4; c++) sums[k + c] += rgba[off + 4 * x + c];
        }
        if ((y + 1) % step === 0 || y === h - 1) {
          for (let x = 0; x < width; x++) {
            const n = Math.min(step, w - x * step) * ((y % step) + 1);
            for (let c = x * 4; c < x * 4 + 4; c++) data[dest + c] = Math.round(sums[c] / n);
          }
          sums.fill(0);
        }
      }
    }
    return { data, width, height, original: Math.max(w, h), format: undefined };
  } finally {
    await reader.close();
  }
}

export async function readImage(file: Entry, max: number) {
  if (file.size > 100 * MiB) throw Error(say('图片超过 100 MiB。', 'Image exceeds 100 MiB.'));
  const reader = new SkinReader(file);
  try {
    const image = await createImageBitmap(new Blob([await reader.read(new Uint8Array(file.size)) as Uint8Array<ArrayBuffer>]),
      { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
    const original = Math.max(image.width, image.height);
    if (original <= max) return { image, original };
    try {
      const { width, height } = dimensions(image.width, image.height, max);
      const resized = await createImageBitmap(image, { resizeWidth: width, resizeHeight: height, premultiplyAlpha: 'none' });
      return { image: resized, original };
    } finally {
      image.close();
    }
  } finally {
    await reader.close();
  }
}

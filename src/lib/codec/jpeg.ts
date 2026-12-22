/**
 * Pure-JS image codecs for Hermes (no DOM canvas on React Native).
 * - JPEG via jpeg-js (decode with typed arrays; encode needs a scoped Buffer shim, see below).
 * - PNG encode with stored (uncompressed) deflate blocks — tiny and dependency-free.
 *
 * TODO(native): move encode/decode/warp to a native module (or VisionKit / ML Kit document
 * scanners, §8.2.1) — pure JS costs ~1–3 s per 2 MP page on a mid-range phone.
 */
import * as jpeg from "jpeg-js";
import type { RgbaImage } from "@freedomscan/imaging";
import type { ImageCodec, RasterImage } from "@freedomscan/pdf";
import { FeatureUnavailableError } from "../safe.ts";

type GlobalWithBuffer = { Buffer?: unknown };

/**
 * jpeg-js's encoder ends with `return Buffer.from(bytes)` whenever `module` exists (always under
 * Metro). Hermes has no Buffer, so install a minimal one only for the duration of the synchronous
 * call and remove it again, so no other library mistakes it for Node's Buffer.
 */
function withBufferShim<T>(fn: () => T): T {
  const g = globalThis as GlobalWithBuffer;
  if (typeof g.Buffer !== "undefined") return fn();
  g.Buffer = { from: (a: ArrayLike<number>) => Uint8Array.from(a) };
  try {
    return fn();
  } finally {
    delete g.Buffer;
  }
}

function asPlainBytes(d: unknown): Uint8Array {
  if (d instanceof Uint8Array) return new Uint8Array(d.buffer, d.byteOffset, d.byteLength);
  return Uint8Array.from(d as ArrayLike<number>);
}

export function decodeJpeg(bytes: Uint8Array, opts: { maxMegapixels?: number } = {}): RgbaImage {
  const out = jpeg.decode(bytes, {
    useTArray: true,
    formatAsRGBA: true,
    tolerantDecoding: true,
    maxResolutionInMP: opts.maxMegapixels ?? 50,
    maxMemoryUsageInMB: 512,
  });
  const data = asPlainBytes(out.data);
  return { width: out.width, height: out.height, data: new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength) };
}

/** @param quality 0..1 (values above 1 are treated as percent). */
export function encodeJpeg(img: RgbaImage, quality = 0.85): Uint8Array {
  const q01 = quality > 1 ? quality / 100 : quality;
  const q = Math.round(Math.min(1, Math.max(0.05, q01)) * 100);
  const res = withBufferShim(() => jpeg.encode({ width: img.width, height: img.height, data: img.data }, q));
  return asPlainBytes(res.data);
}

/** Width/height from a JPEG header (SOFn marker) without decoding. */
export function jpegDimensions(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let i = 2;
  while (i + 9 < bytes.length) {
    if (bytes[i] !== 0xff) {
      i++;
      continue;
    }
    const marker = bytes[i + 1] as number;
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      i += 2;
      continue;
    }
    const len = ((bytes[i + 2] as number) << 8) | (bytes[i + 3] as number);
    const isSof = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (isSof) {
      const height = ((bytes[i + 5] as number) << 8) | (bytes[i + 6] as number);
      const width = ((bytes[i + 7] as number) << 8) | (bytes[i + 8] as number);
      return { width, height };
    }
    i += 2 + len;
  }
  return null;
}

// ---------------------------------------------------------------------------
// PNG (stored deflate) — used for the pdf ImageCodec contract (e.g. images with alpha).
// ---------------------------------------------------------------------------

let crcTable: Uint32Array | null = null;
function crc32(bytes: Uint8Array, start: number, end: number): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (let i = start; i < end; i++) c = (crcTable[(c ^ (bytes[i] as number)) & 0xff] as number) ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function adler32(bytes: Uint8Array): number {
  let a = 1;
  let b = 0;
  for (let i = 0; i < bytes.length; i++) {
    a = (a + (bytes[i] as number)) % 65521;
    b = (b + a) % 65521;
  }
  return ((b << 16) | a) >>> 0;
}

export function encodePngStored(img: RgbaImage): Uint8Array {
  const rowLen = img.width * 4 + 1;
  const raw = new Uint8Array(rowLen * img.height);
  for (let y = 0; y < img.height; y++) {
    raw[y * rowLen] = 0; // filter: none
    raw.set(img.data.subarray(y * img.width * 4, (y + 1) * img.width * 4), y * rowLen + 1);
  }
  const blocks = Math.max(1, Math.ceil(raw.length / 65535));
  const zlib = new Uint8Array(2 + raw.length + blocks * 5 + 4);
  let p = 0;
  zlib[p++] = 0x78;
  zlib[p++] = 0x01;
  for (let b = 0; b < blocks; b++) {
    const start = b * 65535;
    const len = Math.min(65535, raw.length - start);
    zlib[p++] = b === blocks - 1 ? 1 : 0;
    zlib[p++] = len & 0xff;
    zlib[p++] = (len >>> 8) & 0xff;
    zlib[p++] = ~len & 0xff;
    zlib[p++] = (~len >>> 8) & 0xff;
    zlib.set(raw.subarray(start, start + len), p);
    p += len;
  }
  const ad = adler32(raw);
  zlib[p++] = (ad >>> 24) & 0xff;
  zlib[p++] = (ad >>> 16) & 0xff;
  zlib[p++] = (ad >>> 8) & 0xff;
  zlib[p++] = ad & 0xff;

  const chunk = (type: string, data: Uint8Array): Uint8Array => {
    const out = new Uint8Array(12 + data.length);
    const view = new DataView(out.buffer);
    view.setUint32(0, data.length);
    for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
    out.set(data, 8);
    view.setUint32(8 + data.length, crc32(out, 4, 8 + data.length));
    return out;
  };
  const ihdr = new Uint8Array(13);
  const hv = new DataView(ihdr.buffer);
  hv.setUint32(0, img.width);
  hv.setUint32(4, img.height);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const parts = [
    new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", zlib),
    chunk("IEND", new Uint8Array(0)),
  ];
  const total = parts.reduce((n, a) => n + a.length, 0);
  const png = new Uint8Array(total);
  let o = 0;
  for (const part of parts) {
    png.set(part, o);
    o += part.length;
  }
  return png;
}

/** `ImageCodec` for @freedomscan/pdf on React Native (compress/redact/rasterize deps). */
export const jsImageCodec: ImageCodec = {
  async encodeJpeg(img: RasterImage, quality: number) {
    return encodeJpeg(img, quality);
  },
  async encodePng(img: RasterImage) {
    return encodePngStored(img);
  },
  async decode(bytes: Uint8Array, mimeType: string) {
    if (/jpe?g/i.test(mimeType)) return decodeJpeg(bytes);
    throw new FeatureUnavailableError(`decode ${mimeType} on device`);
  },
};

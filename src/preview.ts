import { writeFile } from "node:fs/promises";
import { deflateSync } from "node:zlib";
import { type Canvas, SIZE } from "./canvas.js";

function crc32(buf: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function writeU32BE(buf: Uint8Array, offset: number, value: number): void {
  buf[offset] = (value >> 24) & 0xff;
  buf[offset + 1] = (value >> 16) & 0xff;
  buf[offset + 2] = (value >> 8) & 0xff;
  buf[offset + 3] = value & 0xff;
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const chunk = new Uint8Array(4 + 4 + data.length + 4);
  writeU32BE(chunk, 0, data.length);
  for (let i = 0; i < 4; i++) chunk[4 + i] = type.charCodeAt(i);
  chunk.set(data, 8);
  const crcData = chunk.subarray(4, 8 + data.length);
  writeU32BE(chunk, 8 + data.length, crc32(crcData));
  return chunk;
}

export function canvasToPng(canvas: Canvas, scale = 8): Buffer {
  const w = SIZE * scale;
  const h = SIZE * scale;

  // Build raw image data (filter byte 0 + RGB for each row)
  const raw = new Uint8Array(h * (1 + w * 3));
  for (let y = 0; y < h; y++) {
    const rowOffset = y * (1 + w * 3);
    raw[rowOffset] = 0; // filter: none
    const srcY = Math.floor(y / scale);
    for (let x = 0; x < w; x++) {
      const srcX = Math.floor(x / scale);
      const srcOff = (srcY * SIZE + srcX) * 3;
      const dstOff = rowOffset + 1 + x * 3;
      raw[dstOff] = canvas.pixels[srcOff];
      raw[dstOff + 1] = canvas.pixels[srcOff + 1];
      raw[dstOff + 2] = canvas.pixels[srcOff + 2];
    }
  }

  const compressed = deflateSync(Buffer.from(raw));

  // PNG signature
  const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

  // IHDR: width, height, bit depth 8, color type 2 (RGB)
  const ihdrData = new Uint8Array(13);
  writeU32BE(ihdrData, 0, w);
  writeU32BE(ihdrData, 4, h);
  ihdrData[8] = 8; // bit depth
  ihdrData[9] = 2; // color type RGB
  const ihdr = pngChunk("IHDR", ihdrData);

  // IDAT
  const idat = pngChunk("IDAT", new Uint8Array(compressed));

  // IEND
  const iend = pngChunk("IEND", new Uint8Array(0));

  const png = Buffer.alloc(
    sig.length + ihdr.length + idat.length + iend.length,
  );
  let off = 0;
  png.set(sig, off);
  off += sig.length;
  png.set(ihdr, off);
  off += ihdr.length;
  png.set(idat, off);
  off += idat.length;
  png.set(iend, off);

  return png;
}

export async function savePng(
  canvas: Canvas,
  path: string,
  scale = 8,
): Promise<void> {
  const buf = canvasToPng(canvas, scale);
  await writeFile(path, buf);
}

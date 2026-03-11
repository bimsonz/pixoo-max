import { Canvas, SIZE } from "./canvas.js";
import { colorKey } from "./color.js";
import type { RgbColor } from "./color.js";

export function encodeStaticFrame(canvas: Canvas, timecode = 0): number[] {
  // Build color palette
  const paletteMap = new Map<number, number>();
  const palette: RgbColor[] = [];

  for (let i = 0; i < SIZE * SIZE; i++) {
    const o = i * 3;
    const c: RgbColor = [
      canvas.pixels[o],
      canvas.pixels[o + 1],
      canvas.pixels[o + 2],
    ];
    const key = colorKey(c);
    if (!paletteMap.has(key)) {
      paletteMap.set(key, palette.length);
      palette.push(c);
    }
  }

  const colorCount = palette.length;

  // Determine bits per pixel
  const bitsPerPixel = colorCount <= 1 ? 1 : Math.ceil(Math.log2(colorCount));

  // Encode pixels as palette indices, bit-packed
  const pixelBits: number[] = [];
  for (let i = 0; i < SIZE * SIZE; i++) {
    const o = i * 3;
    const key = colorKey([
      canvas.pixels[o],
      canvas.pixels[o + 1],
      canvas.pixels[o + 2],
    ]);
    const idx = paletteMap.get(key)!;
    // Push bits LSB first
    for (let b = 0; b < bitsPerPixel; b++) {
      pixelBits.push((idx >> b) & 1);
    }
  }

  // Pack bits into bytes
  const pixelBytes: number[] = [];
  for (let i = 0; i < pixelBits.length; i += 8) {
    let byte = 0;
    for (let b = 0; b < 8 && i + b < pixelBits.length; b++) {
      byte |= pixelBits[i + b] << b;
    }
    pixelBytes.push(byte);
  }

  // Flatten palette to RGB bytes
  const paletteBytes: number[] = [];
  for (const c of palette) {
    paletteBytes.push(c[0], c[1], c[2]);
  }

  // Build frame data:
  // [0xAA, frameSizeLo, frameSizeHi, timecodeLo, timecodeHi,
  //  0x03 (palette type for 32x32), colorCountLo, colorCountHi,
  //  ...paletteBytes, ...pixelBytes]
  const innerData = [
    ...paletteBytes,
    ...pixelBytes,
  ];

  const frameSize =
    3 + // timecode(2) + paletteType(1)
    2 + // colorCount(2)
    innerData.length;

  const frameData = [
    0xaa,
    frameSize & 0xff,
    (frameSize >> 8) & 0xff,
    timecode & 0xff,
    (timecode >> 8) & 0xff,
    0x03,
    colorCount & 0xff,
    (colorCount >> 8) & 0xff,
    ...innerData,
  ];

  return frameData;
}

export function encodeStaticImagePayload(canvas: Canvas): number[] {
  const frameData = encodeStaticFrame(canvas);
  // Command 0x44 prefix: [0x00, 0x0A, 0x0A, 0x04]
  return [0x00, 0x0a, 0x0a, 0x04, ...frameData];
}

const CHUNK_SIZE = 200;

export function encodeAnimationPayload(
  frames: Canvas[],
  speed: number,
): number[][] {
  // Encode all frames
  const allFrameData: number[] = [];
  for (let i = 0; i < frames.length; i++) {
    const frameData = encodeStaticFrame(frames[i], speed);
    allFrameData.push(...frameData);
  }

  // Split into chunks for command 0x49
  const chunks: number[][] = [];
  const totalLen = allFrameData.length;

  for (let offset = 0; offset < totalLen; offset += CHUNK_SIZE) {
    const chunk = allFrameData.slice(offset, offset + CHUNK_SIZE);
    const chunkPayload = [
      totalLen & 0xff,
      (totalLen >> 8) & 0xff,
      offset & 0xff,
      (offset >> 8) & 0xff,
      ...chunk,
    ];
    chunks.push(chunkPayload);
  }

  return chunks;
}

import type { RgbColor } from "./color.js";
import { Color } from "./color.js";

export const SIZE = 32;

export class Canvas {
  readonly pixels: Uint8Array;

  constructor() {
    this.pixels = new Uint8Array(SIZE * SIZE * 3);
  }

  private offset(x: number, y: number): number {
    return (y * SIZE + x) * 3;
  }

  setPixel(x: number, y: number, color: RgbColor): this {
    if (x < 0 || x >= SIZE || y < 0 || y >= SIZE) return this;
    const o = this.offset(x, y);
    this.pixels[o] = color[0];
    this.pixels[o + 1] = color[1];
    this.pixels[o + 2] = color[2];
    return this;
  }

  getPixel(x: number, y: number): RgbColor {
    const o = this.offset(x, y);
    return [this.pixels[o], this.pixels[o + 1], this.pixels[o + 2]];
  }

  clear(): this {
    this.pixels.fill(0);
    return this;
  }

  fill(color: RgbColor): this {
    for (let i = 0; i < SIZE * SIZE; i++) {
      const o = i * 3;
      this.pixels[o] = color[0];
      this.pixels[o + 1] = color[1];
      this.pixels[o + 2] = color[2];
    }
    return this;
  }

  fillRect(
    x: number,
    y: number,
    w: number,
    h: number,
    color: RgbColor,
  ): this {
    for (let dy = 0; dy < h; dy++) {
      for (let dx = 0; dx < w; dx++) {
        this.setPixel(x + dx, y + dy, color);
      }
    }
    return this;
  }

  drawRect(
    x: number,
    y: number,
    w: number,
    h: number,
    color: RgbColor,
  ): this {
    for (let dx = 0; dx < w; dx++) {
      this.setPixel(x + dx, y, color);
      this.setPixel(x + dx, y + h - 1, color);
    }
    for (let dy = 0; dy < h; dy++) {
      this.setPixel(x, y + dy, color);
      this.setPixel(x + w - 1, y + dy, color);
    }
    return this;
  }

  drawLine(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    color: RgbColor,
  ): this {
    const dx = Math.abs(x1 - x0);
    const dy = Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1;
    const sy = y0 < y1 ? 1 : -1;
    let err = dx - dy;

    let cx = x0;
    let cy = y0;
    while (true) {
      this.setPixel(cx, cy, color);
      if (cx === x1 && cy === y1) break;
      const e2 = 2 * err;
      if (e2 > -dy) {
        err -= dy;
        cx += sx;
      }
      if (e2 < dx) {
        err += dx;
        cy += sy;
      }
    }
    return this;
  }

  static fromRgbBuffer(buffer: Uint8Array): Canvas {
    const c = new Canvas();
    c.pixels.set(buffer.subarray(0, SIZE * SIZE * 3));
    return c;
  }
}

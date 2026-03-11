import type { RgbColor } from "./color.js";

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

  fillRect(x: number, y: number, w: number, h: number, color: RgbColor): this {
    for (let dy = 0; dy < h; dy++) {
      for (let dx = 0; dx < w; dx++) {
        this.setPixel(x + dx, y + dy, color);
      }
    }
    return this;
  }

  drawRect(x: number, y: number, w: number, h: number, color: RgbColor): this {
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

  drawCircle(cx: number, cy: number, radius: number, color: RgbColor): this {
    let x = radius;
    let y = 0;
    let err = 1 - radius;

    while (x >= y) {
      this.setPixel(cx + x, cy + y, color);
      this.setPixel(cx - x, cy + y, color);
      this.setPixel(cx + x, cy - y, color);
      this.setPixel(cx - x, cy - y, color);
      this.setPixel(cx + y, cy + x, color);
      this.setPixel(cx - y, cy + x, color);
      this.setPixel(cx + y, cy - x, color);
      this.setPixel(cx - y, cy - x, color);
      y++;
      if (err < 0) {
        err += 2 * y + 1;
      } else {
        x--;
        err += 2 * (y - x) + 1;
      }
    }
    return this;
  }

  fillCircle(cx: number, cy: number, radius: number, color: RgbColor): this {
    for (let dy = -radius; dy <= radius; dy++) {
      const halfWidth = Math.floor(Math.sqrt(radius * radius - dy * dy));
      for (let dx = -halfWidth; dx <= halfWidth; dx++) {
        this.setPixel(cx + dx, cy + dy, color);
      }
    }
    return this;
  }

  clone(): Canvas {
    const c = new Canvas();
    c.pixels.set(this.pixels);
    return c;
  }

  scroll(dx: number, dy: number): this {
    const copy = new Uint8Array(this.pixels);
    this.pixels.fill(0);
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) {
        const srcX = x - dx;
        const srcY = y - dy;
        if (srcX >= 0 && srcX < SIZE && srcY >= 0 && srcY < SIZE) {
          const dstO = (y * SIZE + x) * 3;
          const srcO = (srcY * SIZE + srcX) * 3;
          this.pixels[dstO] = copy[srcO];
          this.pixels[dstO + 1] = copy[srcO + 1];
          this.pixels[dstO + 2] = copy[srcO + 2];
        }
      }
    }
    return this;
  }

  blendPixel(x: number, y: number, color: RgbColor, alpha: number): this {
    if (x < 0 || x >= SIZE || y < 0 || y >= SIZE) return this;
    const a = Math.max(0, Math.min(1, alpha));
    const o = this.offset(x, y);
    this.pixels[o] = Math.round(this.pixels[o] * (1 - a) + color[0] * a);
    this.pixels[o + 1] = Math.round(
      this.pixels[o + 1] * (1 - a) + color[1] * a,
    );
    this.pixels[o + 2] = Math.round(
      this.pixels[o + 2] * (1 - a) + color[2] * a,
    );
    return this;
  }

  drawTriangle(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    color: RgbColor,
  ): this {
    this.drawLine(x0, y0, x1, y1, color);
    this.drawLine(x1, y1, x2, y2, color);
    this.drawLine(x2, y2, x0, y0, color);
    return this;
  }

  fillTriangle(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    color: RgbColor,
  ): this {
    // Scanline fill
    const minY = Math.max(0, Math.min(y0, y1, y2));
    const maxY = Math.min(SIZE - 1, Math.max(y0, y1, y2));
    const edges: [number, number, number, number][] = [
      [x0, y0, x1, y1],
      [x1, y1, x2, y2],
      [x2, y2, x0, y0],
    ];

    for (let y = minY; y <= maxY; y++) {
      let minX = SIZE;
      let maxX = -1;
      for (const [ax, ay, bx, by] of edges) {
        if ((ay <= y && by > y) || (by <= y && ay > y)) {
          const t = (y - ay) / (by - ay);
          const ix = Math.round(ax + t * (bx - ax));
          if (ix < minX) minX = ix;
          if (ix > maxX) maxX = ix;
        }
      }
      for (let x = Math.max(0, minX); x <= Math.min(SIZE - 1, maxX); x++) {
        this.setPixel(x, y, color);
      }
    }
    return this;
  }

  drawCanvas(
    source: Canvas,
    dx: number,
    dy: number,
    options?: { transparent?: RgbColor },
  ): this {
    const tKey = options?.transparent;
    for (let sy = 0; sy < SIZE; sy++) {
      for (let sx = 0; sx < SIZE; sx++) {
        const px = source.getPixel(sx, sy);
        if (tKey && px[0] === tKey[0] && px[1] === tKey[1] && px[2] === tKey[2])
          continue;
        this.setPixel(dx + sx, dy + sy, px);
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

export type RgbColor = [r: number, g: number, b: number];

export const Color = {
  BLACK: [0, 0, 0] as RgbColor,
  WHITE: [255, 255, 255] as RgbColor,
  RED: [255, 0, 0] as RgbColor,
  GREEN: [0, 255, 0] as RgbColor,
  BLUE: [0, 0, 255] as RgbColor,
  YELLOW: [255, 255, 0] as RgbColor,
  CYAN: [0, 255, 255] as RgbColor,
  MAGENTA: [255, 0, 255] as RgbColor,
  ORANGE: [255, 165, 0] as RgbColor,
  PURPLE: [128, 0, 128] as RgbColor,
} as const;

export function parseHexColor(hex: string): RgbColor {
  const h = hex.replace(/^#/, "");
  if (h.length === 3) {
    return [
      parseInt(h[0] + h[0], 16),
      parseInt(h[1] + h[1], 16),
      parseInt(h[2] + h[2], 16),
    ];
  }
  if (h.length === 6) {
    return [
      parseInt(h.substring(0, 2), 16),
      parseInt(h.substring(2, 4), 16),
      parseInt(h.substring(4, 6), 16),
    ];
  }
  throw new Error(`Invalid hex color: ${hex}`);
}

export function colorKey(c: RgbColor): number {
  return (c[0] << 16) | (c[1] << 8) | c[2];
}

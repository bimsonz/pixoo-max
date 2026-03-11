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
  PINK: [255, 192, 203] as RgbColor,
  LIME: [0, 255, 0] as RgbColor,
  NAVY: [0, 0, 128] as RgbColor,
  TEAL: [0, 128, 128] as RgbColor,
  MAROON: [128, 0, 0] as RgbColor,
  OLIVE: [128, 128, 0] as RgbColor,
  GRAY: [128, 128, 128] as RgbColor,
  GREY: [128, 128, 128] as RgbColor,
  SILVER: [192, 192, 192] as RgbColor,
  CORAL: [255, 127, 80] as RgbColor,
  SALMON: [250, 128, 114] as RgbColor,
  GOLD: [255, 215, 0] as RgbColor,
  INDIGO: [75, 0, 130] as RgbColor,
  VIOLET: [238, 130, 238] as RgbColor,
  TURQUOISE: [64, 224, 208] as RgbColor,
  BROWN: [139, 69, 19] as RgbColor,
  TAN: [210, 180, 140] as RgbColor,
  SKYBLUE: [135, 206, 235] as RgbColor,
  CRIMSON: [220, 20, 60] as RgbColor,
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

export function resolveColor(value: string): RgbColor {
  const named = Color[value.toUpperCase() as keyof typeof Color];
  if (named) return [...named] as RgbColor;
  return parseHexColor(value);
}

export type HslColor = [h: number, s: number, l: number];

export function rgbToHsl(rgb: RgbColor): HslColor {
  const r = rgb[0] / 255;
  const g = rgb[1] / 255;
  const b = rgb[2] / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;

  if (max === min) return [0, 0, l];

  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h: number;
  if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
  else if (max === g) h = ((b - r) / d + 2) / 6;
  else h = ((r - g) / d + 4) / 6;

  return [h, s, l];
}

export function hslToRgb(hsl: HslColor): RgbColor {
  const [h, s, l] = hsl;
  if (s === 0) {
    const v = Math.round(l * 255);
    return [v, v, v];
  }
  const hue2rgb = (p: number, q: number, t: number) => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [
    Math.round(hue2rgb(p, q, h + 1 / 3) * 255),
    Math.round(hue2rgb(p, q, h) * 255),
    Math.round(hue2rgb(p, q, h - 1 / 3) * 255),
  ];
}

export function lerpColor(a: RgbColor, b: RgbColor, t: number): RgbColor {
  const c = Math.max(0, Math.min(1, t));
  return [
    Math.round(a[0] + (b[0] - a[0]) * c),
    Math.round(a[1] + (b[1] - a[1]) * c),
    Math.round(a[2] + (b[2] - a[2]) * c),
  ];
}

export function dimColor(color: RgbColor, factor: number): RgbColor {
  const f = Math.max(0, Math.min(1, factor));
  return [
    Math.round(color[0] * f),
    Math.round(color[1] * f),
    Math.round(color[2] * f),
  ];
}

export function colorKey(c: RgbColor): number {
  return (c[0] << 16) | (c[1] << 8) | c[2];
}

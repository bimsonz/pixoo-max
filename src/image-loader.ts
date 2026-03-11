import sharp from "sharp";
import { Canvas, SIZE } from "./canvas.js";

export async function loadImage(path: string): Promise<Canvas> {
  const { data } = await sharp(path)
    .resize(SIZE, SIZE, { fit: "cover" })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  return Canvas.fromRgbBuffer(data);
}

export interface GifFrame {
  canvas: Canvas;
  delay: number; // milliseconds
}

export async function loadGif(path: string): Promise<GifFrame[]> {
  const image = sharp(path, { animated: true });
  const metadata = await image.metadata();

  const pageCount = metadata.pages ?? 1;
  const frameDelay = metadata.delay ?? [];
  const frames: GifFrame[] = [];

  for (let i = 0; i < pageCount; i++) {
    const { data } = await sharp(path, { page: i })
      .resize(SIZE, SIZE, { fit: "cover" })
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });

    frames.push({
      canvas: Canvas.fromRgbBuffer(data),
      delay: frameDelay[i] ?? 100,
    });
  }

  return frames;
}

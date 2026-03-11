import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { Animation } from "./animation.js";
import { Canvas } from "./canvas.js";
import { type RgbColor, resolveColor } from "./color.js";
import { drawText, drawTextWrapped, type FontName } from "./font.js";
import { PixooMax } from "./pixoo.js";
import { canvasToPng } from "./preview.js";

const app = new Hono();
const pixoo = new PixooMax();
let lastCanvas: Canvas | null = null;

// Status
app.get("/status", (c) => {
  return c.json({ connected: pixoo.isConnected });
});

// Brightness
app.post("/brightness", async (c) => {
  const { level } = await c.req.json<{ level: number }>();
  await pixoo.setBrightness(level);
  return c.json({ ok: true });
});

// Fill screen with color
app.post("/fill", async (c) => {
  const { color } = await c.req.json<{ color: string }>();
  await pixoo.fill(resolveColor(color));
  return c.json({ ok: true });
});

// Set color directly
app.post("/color", async (c) => {
  const { r, g, b } = await c.req.json<{ r: number; g: number; b: number }>();
  await pixoo.setColor(r, g, b);
  return c.json({ ok: true });
});

// Send image from file path
app.post("/image", async (c) => {
  const { path } = await c.req.json<{ path: string }>();
  await pixoo.sendImage(path);
  return c.json({ ok: true });
});

// Preview last sent canvas as PNG
app.get("/preview", (c) => {
  if (!lastCanvas) return c.json({ error: "No canvas sent yet" }, 404);
  const png = canvasToPng(lastCanvas);
  return new Response(new Uint8Array(png), {
    headers: { "Content-Type": "image/png" },
  });
});

// Render text (auto-wraps and fits to screen)
app.post("/text", async (c) => {
  const { text, color, background, align, font } = await c.req.json<{
    text: string;
    color?: string;
    background?: string;
    align?: "left" | "center" | "right";
    font?: FontName;
  }>();
  const textColor = color ? resolveColor(color) : ([255, 255, 255] as RgbColor);
  const bgColor = background ? resolveColor(background) : undefined;
  await pixoo.sendText(text, textColor, bgColor, {
    align: align ?? "center",
    font,
  });
  return c.json({ ok: true });
});

// Play GIF
app.post("/gif", async (c) => {
  const { path, speed } = await c.req.json<{ path: string; speed?: number }>();
  await pixoo.sendGif(path, speed);
  return c.json({ ok: true });
});

// Set channel
app.post("/channel", async (c) => {
  const { mode } = await c.req.json<{ mode: number }>();
  await pixoo.setChannel(mode);
  return c.json({ ok: true });
});

// Render elements onto a canvas
function renderElements(
  canvas: Canvas,
  elements: Array<Record<string, unknown>>,
): void {
  for (const el of elements) {
    const type = el.type as string;
    const color = el.color
      ? resolveColor(el.color as string)
      : ([255, 255, 255] as RgbColor);
    const font = el.font as FontName | undefined;

    switch (type) {
      case "pixel":
        canvas.setPixel(el.x as number, el.y as number, color);
        break;
      case "line":
        canvas.drawLine(
          el.x0 as number,
          el.y0 as number,
          el.x1 as number,
          el.y1 as number,
          color,
        );
        break;
      case "rect":
        if (el.fill)
          canvas.fillRect(
            el.x as number,
            el.y as number,
            el.w as number,
            el.h as number,
            color,
          );
        else
          canvas.drawRect(
            el.x as number,
            el.y as number,
            el.w as number,
            el.h as number,
            color,
          );
        break;
      case "circle":
        if (el.fill)
          canvas.fillCircle(
            el.cx as number,
            el.cy as number,
            el.r as number,
            color,
          );
        else
          canvas.drawCircle(
            el.cx as number,
            el.cy as number,
            el.r as number,
            color,
          );
        break;
      case "triangle":
        if (el.fill)
          canvas.fillTriangle(
            el.x0 as number,
            el.y0 as number,
            el.x1 as number,
            el.y1 as number,
            el.x2 as number,
            el.y2 as number,
            color,
          );
        else
          canvas.drawTriangle(
            el.x0 as number,
            el.y0 as number,
            el.x1 as number,
            el.y1 as number,
            el.x2 as number,
            el.y2 as number,
            color,
          );
        break;
      case "text":
        if (el.wrap) {
          drawTextWrapped(
            canvas,
            (el.x as number) ?? 0,
            (el.y as number) ?? 0,
            el.text as string,
            color,
            {
              maxWidth: (el.maxWidth as number) ?? 32,
              align: (el.align as "left" | "center" | "right") ?? "left",
              font,
            },
          );
        } else {
          drawText(
            canvas,
            (el.x as number) ?? 0,
            (el.y as number) ?? 0,
            el.text as string,
            color,
            font,
          );
        }
        break;
    }
  }
}

// Composite draw endpoint
app.post("/draw", async (c) => {
  const body = await c.req.json<{
    background?: string;
    elements: Array<Record<string, unknown>>;
  }>();

  const canvas = new Canvas();
  if (body.background) canvas.fill(resolveColor(body.background as string));
  renderElements(canvas, body.elements);

  lastCanvas = canvas;
  await pixoo.sendCanvas(canvas);
  return c.json({ ok: true });
});

// Animation endpoint
app.post("/animation", async (c) => {
  const body = await c.req.json<{
    speed?: number;
    frames: Array<{
      background?: string;
      elements: Array<Record<string, unknown>>;
    }>;
  }>();

  const anim = new Animation(body.speed ?? 100);
  for (const frame of body.frames) {
    anim.addFrame((canvas) => {
      if (frame.background) canvas.fill(resolveColor(frame.background));
      renderElements(canvas, frame.elements);
    });
  }

  await pixoo.sendAnimation(anim);
  return c.json({ ok: true });
});

// Error handling
app.onError((err, c) => {
  console.error("[error]", err.message);
  return c.json({ error: err.message }, 500);
});

// Start
const port = parseInt(process.env.PORT ?? "9876", 10);

console.log("Connecting to Pixoo Max...");
await pixoo.connect();
console.log("Connected!");

const shutdown = () => {
  console.log("\nShutting down...");
  pixoo.disconnect();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

console.log(`Server running on http://localhost:${port}`);
serve({ fetch: app.fetch, port });

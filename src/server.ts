import { Hono } from "hono";
import { serve } from "@hono/node-server";
import { PixooMax } from "./pixoo.js";
import { parseHexColor, Color, type RgbColor } from "./color.js";

const app = new Hono();
const pixoo = new PixooMax();

function resolveColor(value: string): RgbColor {
  const named = Color[value.toUpperCase() as keyof typeof Color];
  if (named) return named;
  return parseHexColor(value);
}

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

// Render text
app.post("/text", async (c) => {
  const { text, color, background } = await c.req.json<{
    text: string;
    color?: string;
    background?: string;
  }>();
  const textColor = color ? resolveColor(color) : Color.WHITE;
  const bgColor = background ? resolveColor(background) : undefined;
  await pixoo.sendText(text, textColor, bgColor);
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

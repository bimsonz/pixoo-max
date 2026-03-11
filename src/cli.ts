#!/usr/bin/env node
import { Command } from "commander";
import type { RgbColor } from "./color.js";
import { Color, parseHexColor } from "./color.js";
import { PixooMax } from "./pixoo.js";

const DEFAULT_ADDRESS = "11:75:58:18:BA:81";

function createPixoo(opts: { address?: string }): PixooMax {
  return new PixooMax({
    address: opts.address ?? process.env.PIXOO_ADDRESS ?? DEFAULT_ADDRESS,
  });
}

async function withPixoo(
  opts: { address?: string },
  fn: (pixoo: PixooMax) => Promise<void>,
): Promise<void> {
  const pixoo = createPixoo(opts);
  try {
    await pixoo.connect();
    await fn(pixoo);
  } finally {
    pixoo.disconnect();
  }
}

const program = new Command()
  .name("pixoo")
  .description("Control a Divoom Pixoo Max 32x32 LED display")
  .option("--address <addr>", "Bluetooth address", DEFAULT_ADDRESS);

program
  .command("brightness <level>")
  .description("Set brightness (0-100)")
  .action(async (level: string) => {
    const opts = program.opts();
    await withPixoo(opts, async (pixoo) => {
      await pixoo.setBrightness(parseInt(level, 10));
      console.log(`Brightness set to ${level}`);
    });
  });

program
  .command("image <path>")
  .description("Send an image file to the display")
  .action(async (path: string) => {
    const opts = program.opts();
    await withPixoo(opts, async (pixoo) => {
      await pixoo.sendImage(path);
      console.log(`Image sent: ${path}`);
    });
  });

program
  .command("text <message>")
  .description("Display text on screen")
  .option("--color <hex>", "Text color", "#ffffff")
  .option("--bg <hex>", "Background color")
  .action(async (message: string, cmdOpts: { color: string; bg?: string }) => {
    const opts = program.opts();
    const color = parseHexColor(cmdOpts.color);
    const bg = cmdOpts.bg ? parseHexColor(cmdOpts.bg) : undefined;
    await withPixoo(opts, async (pixoo) => {
      await pixoo.sendText(message, color, bg);
      console.log(`Text sent: "${message}"`);
    });
  });

program
  .command("gif <path>")
  .description("Play an animated GIF")
  .option("--speed <ms>", "Frame delay in ms")
  .action(async (path: string, cmdOpts: { speed?: string }) => {
    const opts = program.opts();
    const speed = cmdOpts.speed ? parseInt(cmdOpts.speed, 10) : undefined;
    await withPixoo(opts, async (pixoo) => {
      await pixoo.sendGif(path, speed);
      console.log(`GIF sent: ${path}`);
    });
  });

program
  .command("fill <color>")
  .description("Fill screen with a solid color (hex or name)")
  .action(async (colorArg: string) => {
    const opts = program.opts();
    let rgb: RgbColor;
    const named = Color[colorArg.toUpperCase() as keyof typeof Color];
    if (named) {
      rgb = named as RgbColor;
    } else {
      rgb = parseHexColor(colorArg);
    }
    await withPixoo(opts, async (pixoo) => {
      await pixoo.fill(rgb);
      console.log(`Screen filled with ${colorArg}`);
    });
  });

program
  .command("color <r> <g> <b>")
  .description("Set device color (RGB values 0-255)")
  .action(async (r: string, g: string, b: string) => {
    const opts = program.opts();
    await withPixoo(opts, async (pixoo) => {
      await pixoo.setColor(parseInt(r, 10), parseInt(g, 10), parseInt(b, 10));
      console.log(`Color set to (${r}, ${g}, ${b})`);
    });
  });

program.parse();

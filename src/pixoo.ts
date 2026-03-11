import type { Animation } from "./animation.js";
import { Canvas } from "./canvas.js";
import type { RgbColor } from "./color.js";
import { encodeAnimationPayload, encodeStaticImagePayload } from "./encoder.js";
import { drawTextFit, type FontName, type TextAlign } from "./font.js";
import { loadGif, loadImage } from "./image-loader.js";
import { BluetoothTransport } from "./transport.js";

const CMD_BRIGHTNESS = 0x74;
const CMD_IMAGE = 0x44;
const CMD_ANIMATION = 0x49;
const CMD_CHANNEL = 0x45;
const CMD_COLOR = 0x6f;

export interface PixooMaxOptions {
  address?: string;
}

const DEFAULT_ADDRESS = "11:75:58:18:BA:81";

export class PixooMax {
  private transport: BluetoothTransport;
  private address: string;

  constructor(opts: PixooMaxOptions = {}) {
    this.address = opts.address ?? DEFAULT_ADDRESS;
    this.transport = new BluetoothTransport(this.address);
  }

  async connect(): Promise<void> {
    await this.transport.connect();
  }

  disconnect(): void {
    this.transport.disconnect();
  }

  get isConnected(): boolean {
    return this.transport.isConnected;
  }

  async setBrightness(level: number): Promise<void> {
    const clamped = Math.max(0, Math.min(100, Math.round(level)));
    await this.transport.sendCommand(CMD_BRIGHTNESS, [clamped]);
  }

  async setColor(r: number, g: number, b: number): Promise<void> {
    await this.transport.sendCommand(CMD_COLOR, [r & 0xff, g & 0xff, b & 0xff]);
  }

  async setChannel(mode: number): Promise<void> {
    await this.transport.sendCommand(CMD_CHANNEL, [mode & 0xff]);
  }

  async sendCanvas(canvas: Canvas): Promise<void> {
    const payload = encodeStaticImagePayload(canvas);
    await this.transport.sendCommand(CMD_IMAGE, payload);
  }

  async sendImage(path: string): Promise<void> {
    const canvas = await loadImage(path);
    await this.sendCanvas(canvas);
  }

  async sendText(
    text: string,
    color: RgbColor,
    bgColor?: RgbColor,
    options?: { align?: TextAlign; font?: FontName },
  ): Promise<void> {
    const canvas = new Canvas();
    drawTextFit(canvas, text, color, {
      background: bgColor,
      align: options?.align ?? "center",
      font: options?.font,
    });
    await this.sendCanvas(canvas);
  }

  async sendAnimation(animation: Animation): Promise<void> {
    const frames = animation.getFrames();
    const chunks = encodeAnimationPayload(frames, animation.speed);
    for (const chunk of chunks) {
      await this.transport.sendCommand(CMD_ANIMATION, chunk);
    }
  }

  async sendGif(path: string, speed?: number): Promise<void> {
    const frames = await loadGif(path);
    const canvases = frames.map((f) => f.canvas);
    const frameSpeed = speed ?? frames[0]?.delay ?? 100;

    const chunks = encodeAnimationPayload(canvases, frameSpeed);
    for (const chunk of chunks) {
      await this.transport.sendCommand(CMD_ANIMATION, chunk);
    }
  }

  async fill(color: RgbColor): Promise<void> {
    const canvas = new Canvas();
    canvas.fill(color);
    await this.sendCanvas(canvas);
  }
}

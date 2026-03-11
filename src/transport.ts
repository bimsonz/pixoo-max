import { execSync, spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import * as net from "node:net";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const STATUS_FILE = "/tmp/pixoo-bridge-status";
const SOCKET_PATH = "/tmp/pixoo-bridge.sock";

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function buildFrame(cmd: number, payload: number[]): Buffer {
  const dataLen = payload.length + 3;
  const lenLo = dataLen & 0xff;
  const lenHi = (dataLen >> 8) & 0xff;

  const body = [lenLo, lenHi, cmd, ...payload];
  const checksum = body.reduce((a, b) => a + b, 0) & 0xffff;

  return Buffer.from([
    0x01,
    ...body,
    checksum & 0xff,
    (checksum >> 8) & 0xff,
    0x02,
  ]);
}

export class BluetoothTransport {
  private socket: net.Socket | null = null;
  private address: string;
  private _connected = false;
  private bridgeAppPath: string;
  private onDataCallbacks: Array<(data: Buffer) => void> = [];

  constructor(address: string) {
    this.address = address;
    this.bridgeAppPath = resolve(__dirname, "..", "PixooBridge.app");
  }

  private async ensureBridgeRunning(): Promise<void> {
    // Check if bridge is already running and connected
    if (existsSync(STATUS_FILE)) {
      try {
        const status = readFileSync(STATUS_FILE, "utf-8").trim();
        if (status === "CONNECTED" || status === "RECONNECTED") {
          return; // Bridge is running and connected
        }
      } catch {
        // ignore
      }
    }

    // Kill any stale bridge
    try {
      execSync("pkill -f PixooBridge 2>/dev/null", { stdio: "ignore" });
      await sleep(500);
    } catch {
      // OK
    }

    // Clean up stale socket/status
    try {
      execSync(`rm -f ${SOCKET_PATH} ${STATUS_FILE}`, { stdio: "ignore" });
    } catch {
      // OK
    }

    // Launch bridge app
    console.log("Launching Bluetooth bridge...");
    spawn("open", [this.bridgeAppPath, "--args", this.address], {
      detached: true,
      stdio: "ignore",
    }).unref();

    // Wait for bridge to connect
    const startTime = Date.now();
    while (Date.now() - startTime < 30000) {
      await sleep(1000);
      if (existsSync(STATUS_FILE)) {
        try {
          const status = readFileSync(STATUS_FILE, "utf-8").trim();
          if (status === "CONNECTED" || status === "RECONNECTED") {
            console.log("Bluetooth bridge connected.");
            return;
          }
          if (status.startsWith("ERROR")) {
            throw new Error(`Bridge error: ${status}`);
          }
        } catch (e) {
          if (e instanceof Error && e.message.startsWith("Bridge error")) {
            throw e;
          }
        }
      }
    }
    throw new Error("Bridge timeout (30s)");
  }

  async connect(): Promise<void> {
    await this.ensureBridgeRunning();

    // Connect to bridge Unix socket
    this.socket = new net.Socket();

    await new Promise<void>((resolve, reject) => {
      this.socket?.connect(SOCKET_PATH, () => {
        resolve();
      });
      this.socket?.on("error", (err) => {
        reject(new Error(`Socket connect failed: ${err.message}`));
      });
    });

    // Wait for READY message
    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(
        () => reject(new Error("No READY from bridge")),
        5000,
      );
      const onData = (data: Buffer) => {
        if (data.toString().includes("READY")) {
          clearTimeout(timeout);
          this.socket?.removeListener("data", onData);
          resolve();
        }
      };
      this.socket?.on("data", onData);
    });

    // Set up data forwarding
    this.socket.on("data", (data: Buffer) => {
      for (const cb of this.onDataCallbacks) {
        cb(data);
      }
    });

    this.socket.on("error", (err) => {
      console.error("[bridge socket]", err.message);
    });

    this._connected = true;
    // Let connection stabilize
    await sleep(500);
  }

  async send(frame: Buffer): Promise<void> {
    if (!this.socket || !this._connected) throw new Error("Not connected");
    return new Promise((resolve, reject) => {
      this.socket?.write(frame, (err) => {
        if (err) reject(err);
        else resolve();
      });
    });
  }

  async sendCommand(cmd: number, payload: number[] = []): Promise<void> {
    const frame = buildFrame(cmd, payload);
    await this.send(frame);
  }

  onData(callback: (data: Buffer) => void): void {
    this.onDataCallbacks.push(callback);
  }

  disconnect(): void {
    if (this.socket) {
      this.socket.destroy();
      this.socket = null;
      this._connected = false;
    }
    // Don't kill bridge - let it keep the RFCOMM alive for next connection
  }

  get isConnected(): boolean {
    return this._connected;
  }
}

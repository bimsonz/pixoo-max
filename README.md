# pixoo-max

Control a **Divoom Pixoo Max** (32x32 RGB LED pixel display) via Bluetooth from macOS.

The only working Node.js solution for Pixoo Max over Bluetooth — no WiFi required.

## Architecture

```
curl / your app  -->  Hono REST API (port 9876)  -->  PixooMax SDK
                                                         |
                                                    Unix socket IPC
                                                         |
                                                  Swift RFCOMM bridge  -->  Pixoo Max
```

The Pixoo Max is Bluetooth Classic only (no WiFi, no BLE). macOS doesn't expose RFCOMM to Node.js, so a native Swift bridge handles the Bluetooth connection and exposes a Unix socket for the Node.js server.

## Quick Start

```bash
# Install dependencies
pnpm install

# Start the REST API server (connects to Pixoo Max automatically)
pnpm dev

# In another terminal, try it out:
curl -X POST http://localhost:9876/fill -H 'Content-Type: application/json' \
  -d '{"color": "red"}'

curl -X POST http://localhost:9876/text -H 'Content-Type: application/json' \
  -d '{"text": "HELLO WORLD", "color": "#fff", "background": "blue"}'
```

## REST API

All endpoints accept JSON. Colors can be named (`"red"`, `"skyblue"`) or hex (`"#ff0000"`, `"#f00"`).

### Device Control

| Method | Endpoint | Body | Description |
|--------|----------|------|-------------|
| GET | `/status` | — | Connection status |
| POST | `/brightness` | `{ "level": 0-100 }` | Set brightness |
| POST | `/fill` | `{ "color": "red" }` | Fill screen with solid color |

### Content

| Method | Endpoint | Body | Description |
|--------|----------|------|-------------|
| POST | `/text` | `{ "text", "color?", "background?", "align?", "font?" }` | Auto-wrapping text |
| POST | `/image` | `{ "path": "/path/to/image.png" }` | Display image (auto-resized to 32x32) |
| POST | `/gif` | `{ "path": "/path/to/anim.gif", "speed?": 100 }` | Play animated GIF |

### Composite Drawing

Build complex visuals by composing elements:

```bash
curl -X POST http://localhost:9876/draw -H 'Content-Type: application/json' -d '{
  "background": "#000066",
  "elements": [
    { "type": "circle", "cx": 15, "cy": 14, "r": 12, "color": "#ffcc00", "fill": true },
    { "type": "circle", "cx": 11, "cy": 11, "r": 2, "color": "#000000", "fill": true },
    { "type": "circle", "cx": 19, "cy": 11, "r": 2, "color": "#000000", "fill": true },
    { "type": "text", "x": 4, "y": 0, "text": "HI!", "color": "#fff", "font": "3x5" }
  ]
}'
```

**Element types:**

| Type | Properties |
|------|-----------|
| `pixel` | `x, y, color` |
| `line` | `x0, y0, x1, y1, color` |
| `rect` | `x, y, w, h, color, fill?` |
| `circle` | `cx, cy, r, color, fill?` |
| `triangle` | `x0, y0, x1, y1, x2, y2, color, fill?` |
| `text` | `x, y, text, color, font?, wrap?, maxWidth?, align?` |

### Animation

```bash
curl -X POST http://localhost:9876/animation -H 'Content-Type: application/json' -d '{
  "speed": 500,
  "frames": [
    { "background": "red", "elements": [{ "type": "text", "x": 7, "y": 12, "text": "ONE", "color": "white" }] },
    { "background": "blue", "elements": [{ "type": "text", "x": 7, "y": 12, "text": "TWO", "color": "white" }] },
    { "background": "green", "elements": [{ "type": "text", "x": 4, "y": 12, "text": "THREE", "color": "white" }] }
  ]
}'
```

### Preview

```bash
# Get the last-sent frame as a PNG image
curl http://localhost:9876/preview -o preview.png
```

## Fonts

Two built-in bitmap fonts:

| Font | Size | Chars/line | Lines | Best for |
|------|------|-----------|-------|----------|
| `5x7` (default) | 6px wide | 5 | 3 | Readability |
| `3x5` | 4px wide | 8 | 4 | Fitting more text |

Text auto-wraps and centers on the 32x32 display. Specify font with `"font": "3x5"` in API calls.

## Named Colors

`black`, `white`, `red`, `green`, `blue`, `yellow`, `cyan`, `magenta`, `orange`, `purple`, `pink`, `lime`, `navy`, `teal`, `maroon`, `olive`, `gray`/`grey`, `silver`, `coral`, `salmon`, `gold`, `indigo`, `violet`, `turquoise`, `brown`, `tan`, `skyblue`, `crimson`

Plus any hex color: `#ff0000`, `#f00`

## SDK Usage

Use the SDK directly in your own TypeScript/Node.js code:

```typescript
import { PixooMax, Canvas, Color, Animation, drawTextFit, canvasToPng } from "pixoo-max";

const pixoo = new PixooMax();
await pixoo.connect();

// Simple operations
await pixoo.setBrightness(80);
await pixoo.fill(Color.BLUE);
await pixoo.sendText("HELLO", Color.WHITE, Color.BLUE);

// Custom canvas drawing
const canvas = new Canvas();
canvas.fill(Color.BLACK);
canvas.fillCircle(15, 15, 10, Color.RED);
canvas.drawLine(0, 0, 31, 31, Color.WHITE);
await pixoo.sendCanvas(canvas);

// Programmatic animation
const anim = new Animation(200);
for (let i = 0; i < 8; i++) {
  anim.addFrame((c) => {
    c.fill(Color.BLACK);
    c.fillCircle(4 + i * 3, 15, 3, Color.CYAN);
  });
}
await pixoo.sendAnimation(anim);

// Save preview PNG (great for development)
const png = canvasToPng(canvas);
```

## CLI

```bash
pnpm build
pixoo brightness 80
pixoo fill red
pixoo text "HELLO WORLD" --color white --bg blue
pixoo image ./photo.png
pixoo gif ./animation.gif --speed 100
```

## Development

```bash
pnpm dev          # Start server
pnpm check        # Lint + format check (Biome)
pnpm check:fix    # Auto-fix lint + format issues
pnpm typecheck    # TypeScript type checking
pnpm test         # Run tests
```

Pre-commit hooks (via Husky) automatically run `check` and `typecheck` before each commit.

## Prerequisites

- **macOS** (uses IOBluetooth framework via native Swift bridge)
- **Node.js** >= 18
- **pnpm**
- **Xcode Command Line Tools** (for compiling the Swift bridge)
- **blueutil** (`brew install blueutil`) — used for Bluetooth device management

## How It Works

1. The Swift bridge (`PixooBridge.app`) unpairs the device to release the serial port driver, then opens a direct RFCOMM channel
2. It serves a Unix socket at `/tmp/pixoo-bridge.sock`
3. The Node.js transport connects to this socket and sends binary frames
4. Frame protocol: `[0x01, lenLo, lenHi, cmd, ...payload, checksumLo, checksumHi, 0x02]`
5. Images use palette-indexed encoding with variable bit-depth compression

## License

MIT

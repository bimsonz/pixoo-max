import { PixooMax } from "./src/pixoo.js";
import { Canvas } from "./src/canvas.js";
import { Color } from "./src/color.js";
import { drawText } from "./src/font.js";

async function main() {
  const pixoo = new PixooMax();

  console.log("Connecting...");
  await pixoo.connect();

  // Test 1: Draw a simple pattern
  console.log("Drawing pattern...");
  const canvas = new Canvas();

  // Red border
  canvas.drawRect(0, 0, 32, 32, Color.RED);

  // Blue diagonal
  canvas.drawLine(0, 0, 31, 31, Color.BLUE);
  canvas.drawLine(31, 0, 0, 31, Color.BLUE);

  // Green center square
  canvas.fillRect(12, 12, 8, 8, Color.GREEN);

  await pixoo.sendCanvas(canvas);
  await sleep(3000);

  // Test 2: Text
  console.log("Drawing text...");
  const textCanvas = new Canvas();
  textCanvas.fill(Color.BLUE);
  drawText(textCanvas, 1, 4, "HELLO", Color.WHITE);
  drawText(textCanvas, 1, 16, "WORLD", Color.YELLOW);

  await pixoo.sendCanvas(textCanvas);
  await sleep(3000);

  // Test 3: Send the existing img.png if it exists
  try {
    console.log("Sending img.png...");
    await pixoo.sendImage("./img.png");
    await sleep(3000);
  } catch (e) {
    console.log("No img.png found, skipping");
  }

  console.log("Done!");
  pixoo.disconnect();
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

main().catch((err) => {
  console.error("Error:", err);
  process.exit(1);
});

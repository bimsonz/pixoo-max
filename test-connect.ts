import { PixooMax } from "./src/pixoo.js";
import { Color } from "./src/color.js";

async function main() {
  const pixoo = new PixooMax();

  console.log("Connecting to Pixoo Max...");
  await pixoo.connect();
  console.log("Connected!");

  console.log("Setting brightness to 100...");
  await pixoo.setBrightness(100);
  await sleep(1000);

  console.log("Setting brightness to 0 (off)...");
  await pixoo.setBrightness(0);
  await sleep(2000);

  console.log("Setting brightness to 50...");
  await pixoo.setBrightness(50);
  await sleep(1000);

  console.log("Filling screen red...");
  await pixoo.fill(Color.RED);
  await sleep(2000);

  console.log("Filling screen blue...");
  await pixoo.fill(Color.BLUE);
  await sleep(2000);

  console.log("Filling screen green...");
  await pixoo.fill(Color.GREEN);
  await sleep(2000);

  console.log("Disconnecting...");
  pixoo.disconnect();
  console.log("Done!");
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

main().catch((err) => {
  console.error("Error:", err);
  process.exit(1);
});

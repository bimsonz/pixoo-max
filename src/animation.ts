import { Canvas } from "./canvas.js";

export class Animation {
  readonly speed: number;
  private frames: Canvas[] = [];

  constructor(speed = 100) {
    this.speed = speed;
  }

  addFrame(canvasOrRender: Canvas | ((canvas: Canvas) => void)): this {
    if (canvasOrRender instanceof Canvas) {
      this.frames.push(canvasOrRender);
    } else {
      const canvas = new Canvas();
      canvasOrRender(canvas);
      this.frames.push(canvas);
    }
    return this;
  }

  get frameCount(): number {
    return this.frames.length;
  }

  getFrame(index: number): Canvas {
    return this.frames[index];
  }

  getFrames(): Canvas[] {
    return this.frames;
  }
}

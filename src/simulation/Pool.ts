import { POOL_SIZE } from '../constants.ts';
import { type CelestialBody, createBody, resetBody } from './Body.ts';

export class Pool {
  readonly bodies: CelestialBody[];
  private freeIndices: number[];

  constructor(capacity: number = POOL_SIZE) {
    this.bodies = new Array(capacity);
    this.freeIndices = [];

    for (let i = capacity - 1; i >= 0; i--) {
      this.bodies[i] = createBody(i);
      this.freeIndices.push(i);
    }
  }

  acquire(): CelestialBody | null {
    if (this.freeIndices.length === 0) return null;

    const idx = this.freeIndices.pop()!;
    const body = this.bodies[idx];
    resetBody(body);
    body.active = true;
    body.poolIndex = idx;
    return body;
  }

  release(body: CelestialBody): void {
    if (!body.active) return;
    body.active = false;
    this.freeIndices.push(body.poolIndex);
  }

  /** Iterate over all active bodies */
  forEachActive(fn: (body: CelestialBody) => void): void {
    for (let i = 0; i < this.bodies.length; i++) {
      if (this.bodies[i].active) {
        fn(this.bodies[i]);
      }
    }
  }

  get activeCount(): number {
    return this.bodies.length - this.freeIndices.length;
  }
}

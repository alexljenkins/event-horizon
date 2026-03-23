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
    if (this.freeIndices.length === 0) {
      // Pool exhausted — recycle oldest disk particle
      const recycled = this.recycleOldestDisk();
      if (!recycled) return null;
      return recycled;
    }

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

  private recycleOldestDisk(): CelestialBody | null {
    let oldest: CelestialBody | null = null;
    let oldestAge = -1;

    for (const body of this.bodies) {
      if (body.active && body.type === 'disk' && body.age > oldestAge) {
        oldest = body;
        oldestAge = body.age;
      }
    }

    // Fallback: recycle oldest fragment
    if (!oldest) {
      for (const body of this.bodies) {
        if (body.active && body.type === 'fragment' && body.age > oldestAge) {
          oldest = body;
          oldestAge = body.age;
        }
      }
    }

    if (oldest) {
      this.release(oldest);
      return this.acquire();
    }
    return null;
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

import { DataTexture, FloatType, RedFormat, LinearFilter, ClampToEdgeWrapping } from 'three';

const TEX_WIDTH = 512;

export class RadialIntensityTexture {
  readonly texture: DataTexture;
  readonly data: Float32Array;
  dirty = false;
  private decayRate: number;

  constructor(decayRate = 0.92) {
    this.data = new Float32Array(TEX_WIDTH);
    this.decayRate = decayRate;

    this.texture = new DataTexture(this.data, TEX_WIDTH, 1, RedFormat, FloatType);
    this.texture.minFilter = LinearFilter;
    this.texture.magFilter = LinearFilter;
    this.texture.wrapS = ClampToEdgeWrapping;
    this.texture.wrapT = ClampToEdgeWrapping;
    this.texture.needsUpdate = true;
  }

  /** Write heat at normalized radius (0=inner, 1=outer). Additive blend. */
  addHeat(normalizedRadius: number, amount: number): void {
    const clamped = Math.max(0, Math.min(1, normalizedRadius));
    const index = Math.floor(clamped * (TEX_WIDTH - 1));
    this.data[index] += amount;
    this.dirty = true;
  }

  /** Write heat at world-space radius, given inner/outer edges. */
  addHeatAtRadius(worldRadius: number, innerEdge: number, outerEdge: number, amount: number): void {
    const normalizedRadius = (worldRadius - innerEdge) / (outerEdge - innerEdge);
    this.addHeat(normalizedRadius, amount);
  }

  /** Per-frame update: apply temporal decay, mark texture for upload. */
  update(): void {
    if (!this.dirty) return; // skip decay/upload when nothing changed
    for (let i = 0; i < TEX_WIDTH; i++) {
      this.data[i] *= this.decayRate;
      if (this.data[i] < 0.001) this.data[i] = 0;
    }
    this.texture.needsUpdate = true;
    // Check if all values decayed to zero
    if (!this.hasActivity()) this.dirty = false;
  }

  /** Returns true if any texel has nonzero intensity (> 0.001). */
  hasActivity(): boolean {
    for (let i = 0; i < TEX_WIDTH; i++) {
      if (this.data[i] > 0.001) {
        return true;
      }
    }
    return false;
  }

  /** Reset all intensity to zero. */
  clear(): void {
    this.data.fill(0);
    this.dirty = false;
  }
}

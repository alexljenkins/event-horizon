import * as THREE from 'three';
import type { Theme } from '../theme/ThemeGenerator.ts';
import type { GeodesicTemplate } from '../simulation/GeodesicTemplates.ts';
import { findNearestTemplate } from '../simulation/GeodesicTemplates.ts';
import { ParticleShader } from './shaders/particleShader.ts';
import type { RadialIntensityTexture } from './RadialIntensityTexture.ts';
import {
  MAX_PARTICLES,
  RS,
  DISK_INNER_EDGE,
  DISK_OUTER_EDGE,
} from '../constants.ts';

export class Particles {
  readonly particlePoints: THREE.Points;

  // Per-particle state arrays
  private positions: Float32Array;       // x, y, z  ×3
  private velocities: Float32Array;      // vx, vy, vz  ×3
  private ages: Float32Array;
  private heats: Float32Array;
  private templateIndices: Uint32Array;
  private templateProgress: Float32Array;
  private rotationAngles: Float32Array;  // rotation to align template to body orbit angle
  private jitterOffsets: Float32Array;   // jx, jy, jz  ×3
  private colors: Float32Array;          // r, g, b  ×3
  private sizes: Float32Array;
  private alphas: Float32Array;
  private active: Uint8Array;

  private freeList: number[];
  private activeCount: number = 0;

  private templates: GeodesicTemplate[];
  private theme: Theme;

  constructor(templates: GeodesicTemplate[], theme: Theme, scene: THREE.Scene) {
    this.templates = templates;
    this.theme = theme;

    // Allocate typed arrays
    this.positions = new Float32Array(MAX_PARTICLES * 3);
    this.velocities = new Float32Array(MAX_PARTICLES * 3);
    this.ages = new Float32Array(MAX_PARTICLES);
    this.heats = new Float32Array(MAX_PARTICLES);
    this.templateIndices = new Uint32Array(MAX_PARTICLES);
    this.templateProgress = new Float32Array(MAX_PARTICLES);
    this.rotationAngles = new Float32Array(MAX_PARTICLES);
    this.jitterOffsets = new Float32Array(MAX_PARTICLES * 3);
    this.colors = new Float32Array(MAX_PARTICLES * 3);
    this.sizes = new Float32Array(MAX_PARTICLES);
    this.alphas = new Float32Array(MAX_PARTICLES);
    this.active = new Uint8Array(MAX_PARTICLES);

    // Initialize all positions off-screen
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.positions[i * 3 + 1] = -10000;
    }

    // Build free list reversed so pop() yields indices from front of buffer
    this.freeList = new Array(MAX_PARTICLES);
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.freeList[i] = MAX_PARTICLES - 1 - i;
    }

    // Build BufferGeometry
    const geo = new THREE.BufferGeometry();
    geo.setAttribute(
      'position',
      new THREE.BufferAttribute(this.positions, 3).setUsage(THREE.DynamicDrawUsage)
    );
    geo.setAttribute(
      'color',
      new THREE.BufferAttribute(this.colors, 3).setUsage(THREE.DynamicDrawUsage)
    );
    geo.setAttribute(
      'size',
      new THREE.BufferAttribute(this.sizes, 1).setUsage(THREE.DynamicDrawUsage)
    );
    geo.setAttribute(
      'alpha',
      new THREE.BufferAttribute(this.alphas, 1).setUsage(THREE.DynamicDrawUsage)
    );

    const mat = new THREE.ShaderMaterial({
      vertexShader: ParticleShader.vertexShader,
      fragmentShader: ParticleShader.fragmentShader,
      vertexColors: true,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: true,
    });

    this.particlePoints = new THREE.Points(geo, mat);
    this.particlePoints.frustumCulled = false;
    scene.add(this.particlePoints);
  }

  emit(position: THREE.Vector3, velocity: THREE.Vector3, heat: number): boolean {
    if (this.freeList.length === 0) return false;

    const idx = this.freeList.pop()!;

    // Find nearest geodesic template based on horizontal radius
    const radius = Math.sqrt(position.x * position.x + position.z * position.z);
    const template = findNearestTemplate(this.templates, radius);
    const templateIdx = this.templates.indexOf(template);

    const i3 = idx * 3;
    this.positions[i3] = position.x;
    this.positions[i3 + 1] = position.y;
    this.positions[i3 + 2] = position.z;

    this.velocities[i3] = velocity.x;
    this.velocities[i3 + 1] = velocity.y;
    this.velocities[i3 + 2] = velocity.z;

    this.ages[idx] = 0;
    this.heats[idx] = heat;
    this.active[idx] = 1;
    this.templateIndices[idx] = templateIdx >= 0 ? templateIdx : 0;
    this.templateProgress[idx] = 0;
    // Rotation angle to align template (starts on +x axis) to body's actual orbit angle
    this.rotationAngles[idx] = Math.atan2(position.z, position.x);

    // Random jitter offsets: ±15 for x/z, ±8 for y
    this.jitterOffsets[i3] = (Math.random() * 2 - 1) * 15;
    this.jitterOffsets[i3 + 1] = (Math.random() * 2 - 1) * 8;
    this.jitterOffsets[i3 + 2] = (Math.random() * 2 - 1) * 15;

    // Initial color from theme ramp (outer/dark = index 0)
    const c = this.theme.ramp[0];
    this.colors[i3] = c.r;
    this.colors[i3 + 1] = c.g;
    this.colors[i3 + 2] = c.b;

    // Size 4–8 random, alpha 1.0
    this.sizes[idx] = 4 + Math.random() * 4;
    this.alphas[idx] = 1.0;

    this.activeCount++;
    return true;
  }

  update(dt: number): void {
    const geo = this.particlePoints.geometry;

    for (let idx = 0; idx < MAX_PARTICLES; idx++) {
      if (!this.active[idx]) continue;

      this.ages[idx] += dt;
      this.templateProgress[idx] += dt;

      const tIdx = this.templateIndices[idx];
      const template = this.templates[tIdx];
      // Speed factor: traverse ~200 template points in ~10 seconds
      const pointStep = Math.floor(this.templateProgress[idx] * 20);

      const i3 = idx * 3;

      if (template && pointStep < template.points.length) {
        const tp = template.points[pointStep];

        // Rotate template point from reference frame (+x axis) to body's orbit angle
        const angle = this.rotationAngles[idx];
        const cosA = Math.cos(angle);
        const sinA = Math.sin(angle);
        const rotX = tp.x * cosA - tp.z * sinA;
        const rotZ = tp.x * sinA + tp.z * cosA;

        // Jitter decays as particle progresses through template
        const jitterDecay = Math.max(0, 1 - this.templateProgress[idx] / (template.points.length * 0.5 + 1));
        this.positions[i3] = rotX + this.jitterOffsets[i3] * jitterDecay;
        this.positions[i3 + 1] = tp.y + this.jitterOffsets[i3 + 1] * jitterDecay;
        this.positions[i3 + 2] = rotZ + this.jitterOffsets[i3 + 2] * jitterDecay;
      }

      // Heat decay
      this.heats[idx] *= 0.995;

      // Color from theme ramp based on heat
      const heatClamped = Math.max(0, Math.min(1, this.heats[idx]));
      const rampIdx = Math.floor(heatClamped * 7);
      const rampFrac = heatClamped * 7 - rampIdx;
      const rampLow = this.theme.ramp[rampIdx];
      const rampHigh = this.theme.ramp[Math.min(7, rampIdx + 1)];
      this.colors[i3] = rampLow.r + (rampHigh.r - rampLow.r) * rampFrac;
      this.colors[i3 + 1] = rampLow.g + (rampHigh.g - rampLow.g) * rampFrac;
      this.colors[i3 + 2] = rampLow.b + (rampHigh.b - rampLow.b) * rampFrac;

      // Size shrinks with age
      this.sizes[idx] = Math.max(0.5, this.sizes[idx] * 0.999 - dt * 0.05);

      // Alpha fades slowly — particles need time to spiral inward
      this.alphas[idx] = Math.max(0, this.alphas[idx] - dt * 0.03);

      // Check radius for event-horizon capture
      const px = this.positions[i3];
      const py = this.positions[i3 + 1];
      const pz = this.positions[i3 + 2];
      const r2 = px * px + py * py + pz * pz;
      const r = Math.sqrt(r2);

      const pastTemplateEnd = !template || pointStep >= template.points.length;
      const captured = r < RS;
      const faded = this.alphas[idx] <= 0;

      if (captured || pastTemplateEnd || faded) {
        this.active[idx] = 0;
        this.freeList.push(idx);
        this.activeCount--;
        // Move off-screen
        this.positions[i3] = 0;
        this.positions[i3 + 1] = -10000;
        this.positions[i3 + 2] = 0;
        this.alphas[idx] = 0;
      }
    }

    geo.attributes['position'].needsUpdate = true;
    geo.attributes['color'].needsUpdate = true;
    geo.attributes['size'].needsUpdate = true;
    geo.attributes['alpha'].needsUpdate = true;
  }

  writeRadialIntensity(radialTex: RadialIntensityTexture): void {
    for (let idx = 0; idx < MAX_PARTICLES; idx++) {
      if (!this.active[idx]) continue;

      const i3 = idx * 3;
      const py = this.positions[i3 + 1];

      // Only particles near the disk plane
      if (Math.abs(py) >= 20) continue;

      const px = this.positions[i3];
      const pz = this.positions[i3 + 2];
      const r = Math.sqrt(px * px + pz * pz);

      radialTex.addHeatAtRadius(r, DISK_INNER_EDGE, DISK_OUTER_EDGE, this.heats[idx] * 0.5);
    }
  }

  get count(): number {
    return this.activeCount;
  }
}

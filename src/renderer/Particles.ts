import * as THREE from 'three';
import type { Simulation } from '../simulation/Simulation.ts';
import { POOL_SIZE } from '../constants.ts';
import { ParticleShader } from './shaders/particleShader.ts';

const MAX_PARTICLES = POOL_SIZE;

export class Particles {
  readonly particlePoints: THREE.Points;

  private particlePositions: Float32Array;
  private particleColors: Float32Array;
  private particleSizes: Float32Array;
  private particleAlphas: Float32Array;

  constructor(scene: THREE.Scene) {
    // ─── Fragment/Disk Particles ──────────────────────────
    this.particlePositions = new Float32Array(MAX_PARTICLES * 3);
    this.particleColors = new Float32Array(MAX_PARTICLES * 3);
    this.particleSizes = new Float32Array(MAX_PARTICLES);
    this.particleAlphas = new Float32Array(MAX_PARTICLES);

    const particleGeo = new THREE.BufferGeometry();
    particleGeo.setAttribute(
      'position',
      new THREE.BufferAttribute(this.particlePositions, 3).setUsage(THREE.DynamicDrawUsage)
    );
    particleGeo.setAttribute(
      'color',
      new THREE.BufferAttribute(this.particleColors, 3).setUsage(THREE.DynamicDrawUsage)
    );
    particleGeo.setAttribute(
      'size',
      new THREE.BufferAttribute(this.particleSizes, 1).setUsage(THREE.DynamicDrawUsage)
    );
    particleGeo.setAttribute(
      'alpha',
      new THREE.BufferAttribute(this.particleAlphas, 1).setUsage(THREE.DynamicDrawUsage)
    );

    const particleMat = new THREE.ShaderMaterial({
      vertexShader: ParticleShader.vertexShader,
      fragmentShader: ParticleShader.fragmentShader,
      vertexColors: true,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: true,
    });

    this.particlePoints = new THREE.Points(particleGeo, particleMat);
    this.particlePoints.frustumCulled = false;
    scene.add(this.particlePoints);
  }

  sync(sim: Simulation): void {
    let particleIdx = 0;

    sim.pool.forEachActive((body) => {
      if (body.type !== 'fragment' && body.type !== 'disk') return;
      if (body.streamId >= 0) return; // rendered as ribbon by StarStream
      if (particleIdx >= MAX_PARTICLES) return;

      const i3 = particleIdx * 3;
      this.particlePositions[i3] = body.position.x;
      this.particlePositions[i3 + 1] = body.position.y;
      this.particlePositions[i3 + 2] = body.position.z;

      const brightness = body.opacity;
      this.particleColors[i3] = body.color.r * brightness;
      this.particleColors[i3 + 1] = body.color.g * brightness;
      this.particleColors[i3 + 2] = body.color.b * brightness;

      const isDisk = body.type === 'disk';
      this.particleSizes[particleIdx] = body.radius * (isDisk ? 9 : 6);
      this.particleAlphas[particleIdx] = Math.min(
        1,
        brightness * (isDisk ? 0.9 + body.luminosity * 0.5 : 0.75)
      );

      particleIdx++;
    });

    // Update particle draw range
    const particleGeo = this.particlePoints.geometry;
    particleGeo.setDrawRange(0, particleIdx);
    particleGeo.attributes['position'].needsUpdate = true;
    particleGeo.attributes['color'].needsUpdate = true;
    particleGeo.attributes['size'].needsUpdate = true;
    particleGeo.attributes['alpha'].needsUpdate = true;
  }
}

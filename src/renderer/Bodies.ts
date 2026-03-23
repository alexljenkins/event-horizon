import * as THREE from 'three';
import type { Simulation } from '../simulation/Simulation.ts';
import { PlanetShader } from './shaders/planetShader.ts';
import { StarShader } from './shaders/starShader.ts';

const MAX_INSTANCES = 200; // Max visible planets/stars at once

const _matrix = new THREE.Matrix4();
const _auraColor = new THREE.Color();

export class Bodies {
  readonly planetMesh: THREE.InstancedMesh;
  readonly starMesh: THREE.InstancedMesh;
  
  private planetMat: THREE.ShaderMaterial;
  private starMat: THREE.ShaderMaterial;
  private planetColors: Float32Array;
  private planetDisruptions: Float32Array;
  private starColors: Float32Array;
  private starDrains: Float32Array;

  // Screen-readable glows for stars.
  private bodyAuras: THREE.Sprite[] = [];
  private auraTexture: THREE.CanvasTexture;
  private scene: THREE.Scene;

  constructor(scene: THREE.Scene) {
    this.scene = scene;

    // Shared geometry (high-poly sphere for better displacement/lighting)
    const planetGeo = new THREE.SphereGeometry(1, 32, 32);
    const starGeo = planetGeo.clone();
    this.planetColors = new Float32Array(MAX_INSTANCES * 3);
    this.planetDisruptions = new Float32Array(MAX_INSTANCES);
    this.starColors = new Float32Array(50 * 3);
    this.starDrains = new Float32Array(50);
    planetGeo.setAttribute(
      'iColor',
      new THREE.InstancedBufferAttribute(this.planetColors, 3).setUsage(THREE.DynamicDrawUsage)
    );
    planetGeo.setAttribute(
      'iDisruption',
      new THREE.InstancedBufferAttribute(this.planetDisruptions, 1).setUsage(THREE.DynamicDrawUsage)
    );
    starGeo.setAttribute(
      'iColor',
      new THREE.InstancedBufferAttribute(this.starColors, 3).setUsage(THREE.DynamicDrawUsage)
    );
    starGeo.setAttribute(
      'iLuminosityDrain',
      new THREE.InstancedBufferAttribute(this.starDrains, 1).setUsage(THREE.DynamicDrawUsage)
    );

    // Planets — custom shader for rocky texture and tidal heating
    this.planetMat = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.clone(PlanetShader.uniforms),
      vertexShader: PlanetShader.vertexShader,
      fragmentShader: PlanetShader.fragmentShader,
    });
    // Tell Three.js this shader material is used with instancing
    // so it automatically prepends the necessary attributes
    this.planetMesh = new THREE.InstancedMesh(planetGeo, this.planetMat, MAX_INSTANCES);
    this.planetMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.planetMesh.count = 0;
    this.planetMesh.frustumCulled = false;
    scene.add(this.planetMesh);

    // Stars — custom shader for plasma surface and tidal heating
    this.starMat = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.clone(StarShader.uniforms),
      vertexShader: StarShader.vertexShader,
      fragmentShader: StarShader.fragmentShader,
    });
    this.starMesh = new THREE.InstancedMesh(starGeo, this.starMat, 50);
    this.starMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.starMesh.count = 0;
    this.starMesh.frustumCulled = false;
    scene.add(this.starMesh);

    this.auraTexture = this.createGlowTexture();
  }

  sync(sim: Simulation, time: number): void {
    // Update uniforms
    this.planetMat.uniforms.uTime.value = time;
    this.starMat.uniforms.uTime.value = time;

    let planetIdx = 0;
    let starIdx = 0;
    let auraIdx = 0;

    sim.pool.forEachActive((body) => {
      if (body.type === 'fragment' || body.type === 'disk') return;

      const { position, radius, color, type } = body;
      const visualScale = 1 + body.spawnPulse * 0.12;
      const visibleRadius = radius * visualScale * (type === 'star' ? 0.72 : 1.0);

      if (type === 'planet') {
        if (planetIdx >= MAX_INSTANCES) return;

        _matrix.makeScale(visibleRadius, visibleRadius, visibleRadius);
        _matrix.setPosition(position.x, position.y, position.z);
        this.planetMesh.setMatrixAt(planetIdx, _matrix);
        const planetColorOffset = planetIdx * 3;
        this.planetColors[planetColorOffset] = color.r;
        this.planetColors[planetColorOffset + 1] = color.g;
        this.planetColors[planetColorOffset + 2] = color.b;
        this.planetDisruptions[planetIdx] = body.disruptionProgress;
        planetIdx++;
      } else if (type === 'star') {
        if (starIdx >= 50) return;

        _matrix.makeScale(visibleRadius, visibleRadius, visibleRadius);
        _matrix.setPosition(position.x, position.y, position.z);
        this.starMesh.setMatrixAt(starIdx, _matrix);
        const starColorOffset = starIdx * 3;
        this.starColors[starColorOffset] = color.r;
        this.starColors[starColorOffset + 1] = color.g;
        this.starColors[starColorOffset + 2] = color.b;
        this.starDrains[starIdx] = body.luminosityDrain;
        starIdx++;
      }

      const auraStrength =
        type === 'star'
          ? 0.06 + body.luminosity * 0.22 + body.spawnPulse * 0.08 + body.heat * 0.04
          : 0.0;
      const auraScale = visibleRadius * 3.3 * (1 + body.spawnPulse * 0.06);

      if (type === 'star' && auraIdx < this.bodyAuras.length) {
        const aura = this.bodyAuras[auraIdx];
        const material = aura.material as THREE.SpriteMaterial;
        aura.position.copy(position);
        aura.scale.set(auraScale, auraScale, 1);
        material.opacity = auraStrength;
        _auraColor.copy(color);
        _auraColor.lerp(new THREE.Color(0xfff1d6), 0.3);
        material.color.copy(_auraColor);
        aura.visible = auraStrength > 0.03;
      } else if (type === 'star') {
        const auraMaterial = new THREE.SpriteMaterial({
          map: this.auraTexture,
          color: color.clone(),
          blending: THREE.AdditiveBlending,
          transparent: true,
          depthWrite: false,
          opacity: auraStrength,
        });
        const aura = new THREE.Sprite(auraMaterial);
        aura.position.copy(position);
        aura.scale.set(auraScale, auraScale, 1);
        aura.visible = auraStrength > 0.03;
        this.scene.add(aura);
        this.bodyAuras.push(aura);
      }

      if (type === 'star') {
        auraIdx++;
      }
    });

    // Update counts
    this.planetMesh.count = planetIdx;
    if (planetIdx > 0) {
      this.planetMesh.instanceMatrix.needsUpdate = true;
      (this.planetMesh.geometry.getAttribute('iColor') as THREE.InstancedBufferAttribute).needsUpdate = true;
      (this.planetMesh.geometry.getAttribute('iDisruption') as THREE.InstancedBufferAttribute).needsUpdate = true;
    }

    this.starMesh.count = starIdx;
    if (starIdx > 0) {
      this.starMesh.instanceMatrix.needsUpdate = true;
      (this.starMesh.geometry.getAttribute('iColor') as THREE.InstancedBufferAttribute).needsUpdate = true;
      (this.starMesh.geometry.getAttribute('iLuminosityDrain') as THREE.InstancedBufferAttribute).needsUpdate = true;
    }

    // Hide unused auras
    for (let i = auraIdx; i < this.bodyAuras.length; i++) {
      this.bodyAuras[i].visible = false;
    }
  }

  private createGlowTexture(): THREE.CanvasTexture {
    const size = 128;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;

    const cx = size / 2;
    const cy = size / 2;
    const gradient = ctx.createRadialGradient(cx, cy, 0, cx, cy, cx);
    gradient.addColorStop(0, 'rgba(255, 230, 160, 0.8)');
    gradient.addColorStop(0.2, 'rgba(255, 180, 80, 0.4)');
    gradient.addColorStop(0.5, 'rgba(255, 120, 30, 0.15)');
    gradient.addColorStop(1, 'rgba(0, 0, 0, 0)');

    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, size, size);

    return new THREE.CanvasTexture(canvas);
  }
}

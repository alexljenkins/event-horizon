import * as THREE from 'three';
import { BH_RADIUS } from '../constants.ts';

export class BlackHole {
  readonly group: THREE.Group;
  private shadowMat: THREE.MeshBasicMaterial;
  private shadowMesh: THREE.Mesh;
  private ringMat: THREE.SpriteMaterial;
  private ring2Mat: THREE.SpriteMaterial;
  private coronaMat: THREE.SpriteMaterial;

  constructor() {
    this.group = new THREE.Group();

    // ─── Shadow sphere ─────────────────────────────────────
    const shadowGeo = new THREE.SphereGeometry(BH_RADIUS, 32, 32);
    this.shadowMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.0 });
    this.shadowMesh = new THREE.Mesh(shadowGeo, this.shadowMat);
    // Removed renderOrder = 10 so it renders before transparent objects
    this.group.add(this.shadowMesh);

    // ─── Photon ring sprites ───────────────────────────────
    this.ringMat = new THREE.SpriteMaterial({
      map: this.createRingTexture(0.47, 0.54),
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
      opacity: 0.0,
      color: 0xffeed0,
    });
    const photonRing = new THREE.Sprite(this.ringMat);
    photonRing.scale.set(BH_RADIUS * 2.08, BH_RADIUS * 2.08, 1);
    this.group.add(photonRing);

    this.ring2Mat = new THREE.SpriteMaterial({
      map: this.createRingTexture(0.56, 0.7),
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
      opacity: 0.0,
      color: 0xffc37f,
    });
    const secondaryRing = new THREE.Sprite(this.ring2Mat);
    secondaryRing.scale.set(BH_RADIUS * 2.7, BH_RADIUS * 2.7, 1);
    this.group.add(secondaryRing);

    // ─── Corona glow sprite ────────────────────────────────
    const coronaTexture = this.createCoronaTexture();
    this.coronaMat = new THREE.SpriteMaterial({
      map: coronaTexture,
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
      opacity: 0.0,
    });
    const corona = new THREE.Sprite(this.coronaMat);
    corona.scale.set(BH_RADIUS * 6, BH_RADIUS * 6, 1);
    this.group.add(corona);

    // Ambient and Point lights removed as planets now use custom shaders 
    // with rim lighting and tidal heating.
  }

  update(innerGlow: number, haloGlow: number): void {
    const visibility = Math.max(innerGlow, haloGlow);
    this.shadowMesh.visible = visibility > 0.004;
    this.shadowMat.opacity = Math.min(1, visibility * 2.4);
    this.shadowMat.color.setRGB(innerGlow * 0.02, innerGlow * 0.012, innerGlow * 0.008);
    this.ringMat.opacity = visibility > 0.004 ? haloGlow * 0.5 + innerGlow * 0.2 : 0.0;
    this.ring2Mat.opacity = visibility > 0.004 ? haloGlow * 0.32 : 0.0;
    this.coronaMat.opacity = visibility > 0.004 ? innerGlow * 0.1 : 0.0;
  }

  private createCoronaTexture(): THREE.CanvasTexture {
    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;

    const cx = size / 2;
    const cy = size / 2;
    const gradient = ctx.createRadialGradient(cx, cy, 0, cx, cy, cx);
    gradient.addColorStop(0, 'rgba(0, 0, 0, 0)');
    gradient.addColorStop(0.2, 'rgba(0, 0, 0, 0)');
    gradient.addColorStop(0.35, 'rgba(255, 190, 120, 0.04)');
    gradient.addColorStop(0.5, 'rgba(255, 120, 40, 0.02)');
    gradient.addColorStop(1, 'rgba(0, 0, 0, 0)');

    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, size, size);

    const texture = new THREE.CanvasTexture(canvas);
    return texture;
  }

  private createRingTexture(inner: number, outer: number): THREE.CanvasTexture {
    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;

    const cx = size / 2;
    const cy = size / 2;
    const gradient = ctx.createRadialGradient(cx, cy, size * inner, cx, cy, size * outer);
    gradient.addColorStop(0.0, 'rgba(255, 210, 140, 0)');
    gradient.addColorStop(0.35, 'rgba(255, 220, 170, 0.35)');
    gradient.addColorStop(0.55, 'rgba(255, 165, 70, 0.18)');
    gradient.addColorStop(1.0, 'rgba(0, 0, 0, 0)');

    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, size, size);

    return new THREE.CanvasTexture(canvas);
  }
}

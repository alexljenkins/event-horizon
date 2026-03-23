import * as THREE from 'three';
import { DISK_INNER, DISK_OUTER, BH_RADIUS } from '../constants.ts';
import type { Simulation } from '../simulation/Simulation.ts';
import { DiskShader } from './shaders/diskShader.ts';

export class AccretionDisk {
  readonly group: THREE.Group;
  private equatorialGroup: THREE.Group;
  private haloGroup: THREE.Group;
  private materials: THREE.ShaderMaterial[] = [];

  constructor() {
    this.group = new THREE.Group();
    
    this.equatorialGroup = new THREE.Group();
    this.haloGroup = new THREE.Group();
    
    this.group.add(this.equatorialGroup);
    this.group.add(this.haloGroup);

    // The physical disk stays in the equatorial plane; only the lensed image faces the camera.
    this.equatorialGroup.rotation.x = -Math.PI / 2;
    this.haloGroup.position.y = BH_RADIUS * 0.04;

    const innerColor = new THREE.Color(0xfff0d0);
    const midColor = new THREE.Color(0xffa24a);
    const outerColor = new THREE.Color(0x4c1406);

    // Layer a thin equatorial disk with a separate lensed back-side image.
    const rings = [
      { inner: DISK_INNER, outer: DISK_OUTER, haloScaleX: 1.36, haloScaleY: 0.84, frontWidth: 0.06 },
      { inner: DISK_INNER * 1.01, outer: DISK_OUTER * 0.88, haloScaleX: 1.2, haloScaleY: 0.68, frontWidth: 0.05 },
      { inner: DISK_INNER * 1.07, outer: DISK_OUTER * 1.06, haloScaleX: 1.48, haloScaleY: 0.96, frontWidth: 0.1 },
      { inner: DISK_INNER * 1.16, outer: DISK_OUTER * 1.18, haloScaleX: 1.66, haloScaleY: 1.08, frontWidth: 0.16 },
      { inner: DISK_INNER * 1.28, outer: DISK_OUTER * 1.28, haloScaleX: 1.82, haloScaleY: 1.18, frontWidth: 0.24 },
    ];

    for (const ring of rings) {
      const geo = new THREE.RingGeometry(ring.inner, ring.outer, 256, 6);

      const createMaterial = (isHalo: boolean): THREE.ShaderMaterial =>
        new THREE.ShaderMaterial({
          uniforms: {
            uTime: { value: 0 },
            uBaseBrightness: { value: 0.05 },
            uInnerGlow: { value: 0 },
            uMidGlow: { value: 0 },
            uOuterGlow: { value: 0 },
            uHaloGlow: { value: 0 },
            uInnerRadius: { value: ring.inner },
            uOuterRadius: { value: ring.outer },
            uInnerColor: { value: innerColor.clone() },
            uMidColor: { value: midColor.clone() },
            uOuterColor: { value: outerColor.clone() },
            uFront: { value: DISK_OUTER },
            uFrontWidth: { value: ring.frontWidth },
            uIsHalo: { value: isHalo ? 1.0 : 0.0 },
          },
          vertexShader: DiskShader.vertexShader,
          fragmentShader: DiskShader.fragmentShader,
          transparent: true,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
          depthWrite: false,
          depthTest: !isHalo,
        });

      const matEq = createMaterial(false);
      const meshEq = new THREE.Mesh(geo, matEq);
      this.equatorialGroup.add(meshEq);
      this.materials.push(matEq);

      const matHalo = createMaterial(true);
      const meshHalo = new THREE.Mesh(geo, matHalo);
      meshHalo.scale.set(ring.haloScaleX, ring.haloScaleY, 1);
      this.haloGroup.add(meshHalo);
      this.materials.push(matHalo);
    }
  }

  update(simulation: Simulation, time: number, camera: THREE.Camera): void {
    this.haloGroup.lookAt(camera.position);

    for (const mat of this.materials) {
      mat.uniforms['uTime'].value = time;
      mat.uniforms['uBaseBrightness'].value = simulation.diskBrightness > 0.01 ? 0.02 + simulation.diskOuterGlow * 0.04 : 0.0;
      mat.uniforms['uInnerGlow'].value = simulation.diskInnerGlow;
      mat.uniforms['uMidGlow'].value = simulation.diskMidGlow;
      mat.uniforms['uOuterGlow'].value = simulation.diskOuterGlow;
      mat.uniforms['uHaloGlow'].value = simulation.diskHaloGlow;
      mat.uniforms['uFront'].value = simulation.accretionFront;
    }
  }
}

import * as THREE from 'three';

export class Starfield {
  readonly points: THREE.Points;

  constructor(scene: THREE.Scene) {
    const count = 2000;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const sizes = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      // Random positions on a large sphere
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      const r = 8000 + Math.random() * 2000;

      const i3 = i * 3;
      positions[i3] = r * Math.sin(phi) * Math.cos(theta);
      positions[i3 + 1] = r * Math.sin(phi) * Math.sin(theta);
      positions[i3 + 2] = r * Math.cos(phi);

      // Slightly varying colors (white with hint of blue/yellow)
      const warmth = Math.random();
      colors[i3] = 0.8 + warmth * 0.2;
      colors[i3 + 1] = 0.8 + warmth * 0.15;
      colors[i3 + 2] = 0.9 + (1 - warmth) * 0.1;

      sizes[i] = 0.5 + Math.random() * 1.5;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.setAttribute('size', new THREE.BufferAttribute(sizes, 1));

    const mat = new THREE.PointsMaterial({
      size: 1.5,
      vertexColors: true,
      sizeAttenuation: false, // Fixed screen size — always look like distant dots
      transparent: true,
      opacity: 0.7,
    });

    this.points = new THREE.Points(geo, mat);
    scene.add(this.points);
  }
}

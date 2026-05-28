import * as THREE from 'three';
import type { Simulation } from '../simulation/Simulation.ts';
import type { CelestialBody } from '../simulation/Body.ts';
import { StreamShader } from './shaders/streamShader.ts';

/** Max stream particles across all active streams */
const MAX_STREAM_PARTICLES = 1024;
/** Segments per light-drain streamer ribbon */
const DRAIN_STREAMER_SEGMENTS = 24;
/** Two vertices (left + right) per particle, plus room for source-star caps */
const MAX_VERTICES = MAX_STREAM_PARTICLES * 2 + 8;
/** Six indices (two triangles) per ribbon segment */
const MAX_INDICES = MAX_STREAM_PARTICLES * 6;
/** Break the ribbon when consecutive particles are further apart than this */
const MAX_GAP_DIST_SQ = 90 * 90;

const _tangent = new THREE.Vector3();
const _toCamera = new THREE.Vector3();
const _perp = new THREE.Vector3();
const _bezierPt = new THREE.Vector3();
const _p0 = new THREE.Vector3();
const _p1 = new THREE.Vector3();
const _p2 = new THREE.Vector3();
const _p3 = new THREE.Vector3();

export class StarStream {
  readonly mesh: THREE.Mesh;
  private material: THREE.ShaderMaterial;

  private positions: Float32Array;
  private uvs: Float32Array;
  private colors: Float32Array;
  private alphas: Float32Array;
  private indices: Uint16Array;
  private geometry: THREE.BufferGeometry;

  constructor(scene: THREE.Scene) {
    this.positions = new Float32Array(MAX_VERTICES * 3);
    this.uvs = new Float32Array(MAX_VERTICES * 2);
    this.colors = new Float32Array(MAX_VERTICES * 3);
    this.alphas = new Float32Array(MAX_VERTICES);
    this.indices = new Uint16Array(MAX_INDICES);

    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute(
      'position',
      new THREE.BufferAttribute(this.positions, 3).setUsage(THREE.DynamicDrawUsage)
    );
    this.geometry.setAttribute(
      'uv',
      new THREE.BufferAttribute(this.uvs, 2).setUsage(THREE.DynamicDrawUsage)
    );
    this.geometry.setAttribute(
      'color',
      new THREE.BufferAttribute(this.colors, 3).setUsage(THREE.DynamicDrawUsage)
    );
    this.geometry.setAttribute(
      'alpha',
      new THREE.BufferAttribute(this.alphas, 1).setUsage(THREE.DynamicDrawUsage)
    );
    this.geometry.setIndex(
      new THREE.BufferAttribute(this.indices, 1).setUsage(THREE.DynamicDrawUsage)
    );

    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uStreamerIntensity: { value: 0.0 },
      },
      vertexShader: StreamShader.vertexShader,
      fragmentShader: StreamShader.fragmentShader,
      vertexColors: true,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: true,
      side: THREE.DoubleSide,
    });

    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
  }

  sync(sim: Simulation, camera: THREE.Camera, time: number): void {
    this.material.uniforms['uTime'].value = time;

    // ── Collect stream particles and locate source stars ───────
    const sourceStars = new Map<number, CelestialBody>();
    const streamMap = new Map<number, CelestialBody[]>();

    sim.pool.forEachActive((body) => {
      if (body.type === 'star' && body.intact) {
        sourceStars.set(body.poolIndex, body);
      }
      if (body.streamId >= 0 && (body.type === 'fragment' || body.type === 'disk')) {
        let list = streamMap.get(body.streamId);
        if (!list) {
          list = [];
          streamMap.set(body.streamId, list);
        }
        list.push(body);
      }
    });

    let vertIdx = 0;
    let idxIdx = 0;
    const camPos = camera.position;

    for (const [streamId, particles] of streamMap) {
      // Oldest first (BH end) → newest last (star end)
      particles.sort((a, b) => b.age - a.age);
      if (particles.length < 2) continue;

      const sourceStar = sourceStars.get(streamId) ?? null;
      const count = particles.length;

      for (let i = 0; i < count; i++) {
        if (vertIdx + 2 > MAX_VERTICES) break;

        const p = particles[i];
        const t = i / (count - 1); // 0 = BH end, 1 = star end

        // Gap detection
        let gap = false;
        if (i > 0) {
          const dx = p.position.x - particles[i - 1].position.x;
          const dy = p.position.y - particles[i - 1].position.y;
          const dz = p.position.z - particles[i - 1].position.z;
          gap = dx * dx + dy * dy + dz * dz > MAX_GAP_DIST_SQ;
        }

        // Tangent direction
        if (i < count - 1) {
          _tangent.subVectors(particles[i + 1].position, p.position);
        } else if (sourceStar) {
          _tangent.subVectors(sourceStar.position, p.position);
        } else {
          _tangent.subVectors(p.position, particles[i - 1].position);
        }
        if (_tangent.lengthSq() < 1e-8) _tangent.set(1, 0, 0);
        _tangent.normalize();

        // Camera-facing perpendicular
        _toCamera.subVectors(camPos, p.position);
        _perp.crossVectors(_tangent, _toCamera);
        if (_perp.lengthSq() < 1e-6) {
          _perp.set(-_tangent.z, 0, _tangent.x);
        }
        _perp.normalize();

        // Width: radius + luminosity, tapering toward BH end
        const baseWidth = p.radius * (4.0 + p.luminosity * 4.0);
        const taper = 0.2 + t * 0.8;
        const width = Math.max(0.3, baseWidth * taper);

        this.writePair(vertIdx, p.position, _perp, width, t, p.color, p.opacity);

        // Connect to previous pair
        if (i > 0 && !gap && idxIdx + 6 <= MAX_INDICES) {
          this.writeQuad(idxIdx, vertIdx - 2, vertIdx);
          idxIdx += 6;
        }

        vertIdx += 2;
      }

      // ── Connect ribbon to source star surface ───────────────
      if (
        sourceStar &&
        vertIdx + 2 <= MAX_VERTICES &&
        idxIdx + 6 <= MAX_INDICES &&
        count > 0
      ) {
        const last = particles[count - 1];
        const dx = sourceStar.position.x - last.position.x;
        const dy = sourceStar.position.y - last.position.y;
        const dz = sourceStar.position.z - last.position.z;
        const distSq = dx * dx + dy * dy + dz * dz;

        if (distSq < MAX_GAP_DIST_SQ && distSq > 0.01) {
          _tangent.set(dx, dy, dz).normalize();
          _toCamera.subVectors(camPos, sourceStar.position);
          _perp.crossVectors(_tangent, _toCamera);
          if (_perp.lengthSq() < 1e-6) _perp.set(-_tangent.z, 0, _tangent.x);
          _perp.normalize();

          const starWidth = sourceStar.radius * 0.35;
          this.writePair(
            vertIdx,
            sourceStar.position,
            _perp,
            starWidth,
            1, // u = star end
            sourceStar.color,
            0.85
          );

          this.writeQuad(idxIdx, vertIdx - 2, vertIdx);
          idxIdx += 6;
          vertIdx += 2;
        }
      }
    }

    // ── Light-drain streamers: star → black hole ──────────────
    let maxDrain = 0;
    sim.pool.forEachActive((body) => {
      if (body.type !== 'star' || body.luminosityDrain <= 0 || !body.active) return;
      if (vertIdx + (DRAIN_STREAMER_SEGMENTS + 1) * 2 > MAX_VERTICES) return;

      maxDrain = Math.max(maxDrain, body.luminosityDrain);

      // Cubic bezier: star → BH (origin)
      // p0 = star position, p3 = origin
      // Control points add a slight perpendicular bulge for visual curvature
      _p0.copy(body.position);
      _p3.set(0, 0, 0);

      // Perpendicular bulge direction (cross with up or camera-up)
      _p1.copy(_p0).multiplyScalar(0.65);
      _p2.copy(_p0).multiplyScalar(0.3);
      // Offset control points slightly perpendicular to the line
      const bulge = body.position.length() * 0.18;
      const bx = -body.position.y;
      const by = body.position.x;
      const bLen = Math.sqrt(bx * bx + by * by);
      if (bLen > 1e-4) {
        _p1.x += (bx / bLen) * bulge;
        _p1.y += (by / bLen) * bulge;
        _p2.x += (bx / bLen) * bulge * 0.5;
        _p2.y += (by / bLen) * bulge * 0.5;
      }

      const opacity = body.luminosityDrain;
      // Use the body's color for the streamer
      const starColor = body.color;

      const segCount = DRAIN_STREAMER_SEGMENTS;
      let prevVertIdx = -1;

      for (let i = 0; i <= segCount; i++) {
        if (vertIdx + 2 > MAX_VERTICES) break;

        const tSeg = i / segCount;
        // Cubic bezier evaluation
        const u = 1 - tSeg;
        const uu = u * u;
        const tt = tSeg * tSeg;
        _bezierPt.set(
          uu * u * _p0.x + 3 * uu * tSeg * _p1.x + 3 * u * tt * _p2.x + tt * tSeg * _p3.x,
          uu * u * _p0.y + 3 * uu * tSeg * _p1.y + 3 * u * tt * _p2.y + tt * tSeg * _p3.y,
          uu * u * _p0.z + 3 * uu * tSeg * _p1.z + 3 * u * tt * _p2.z + tt * tSeg * _p3.z,
        );

        // Tangent approximation (finite difference)
        if (i < segCount) {
          const tNext = (i + 1) / segCount;
          const un = 1 - tNext;
          const uun = un * un;
          const ttn = tNext * tNext;
          _tangent.set(
            uun * un * _p0.x + 3 * uun * tNext * _p1.x + 3 * un * ttn * _p2.x + ttn * tNext * _p3.x,
            uun * un * _p0.y + 3 * uun * tNext * _p1.y + 3 * un * ttn * _p2.y + ttn * tNext * _p3.y,
            uun * un * _p0.z + 3 * uun * tNext * _p1.z + 3 * un * ttn * _p2.z + ttn * tNext * _p3.z,
          ).sub(_bezierPt);
        }
        // else _tangent keeps its last value
        if (_tangent.lengthSq() < 1e-8) _tangent.set(1, 0, 0);
        _tangent.normalize();

        _toCamera.subVectors(camPos, _bezierPt);
        _perp.crossVectors(_tangent, _toCamera);
        if (_perp.lengthSq() < 1e-6) _perp.set(-_tangent.z, 0, _tangent.x);
        _perp.normalize();

        // Width tapers from thick at star to thin near BH
        const taperT = 1 - tSeg; // 1 at star, 0 at BH
        const width = Math.max(0.4, body.radius * 0.5 * taperT * (0.4 + body.luminosityDrain));
        const segOpacity = opacity * (0.25 + taperT * 0.75);

        this.writePair(vertIdx, _bezierPt, _perp, width, tSeg, starColor, segOpacity);

        if (prevVertIdx >= 0 && idxIdx + 6 <= MAX_INDICES) {
          this.writeQuad(idxIdx, prevVertIdx, vertIdx);
          idxIdx += 6;
        }

        prevVertIdx = vertIdx;
        vertIdx += 2;
      }
    });

    // Boost shader brightness when drain streamers are active
    this.material.uniforms['uStreamerIntensity'].value = maxDrain;

    // ── Upload ────────────────────────────────────────────────
    this.geometry.setDrawRange(0, idxIdx);
    this.geometry.attributes['position'].needsUpdate = true;
    this.geometry.attributes['uv'].needsUpdate = true;
    this.geometry.attributes['color'].needsUpdate = true;
    this.geometry.attributes['alpha'].needsUpdate = true;
    if (this.geometry.index) {
      (this.geometry.index as THREE.BufferAttribute).needsUpdate = true;
    }
  }

  // ── Helpers ───────────────────────────────────────────────

  private writePair(
    base: number,
    pos: THREE.Vector3,
    perp: THREE.Vector3,
    width: number,
    u: number,
    color: THREE.Color,
    opacity: number
  ): void {
    const v3 = base * 3;
    const v2 = base * 2;

    // Left vertex
    this.positions[v3] = pos.x + perp.x * width;
    this.positions[v3 + 1] = pos.y + perp.y * width;
    this.positions[v3 + 2] = pos.z + perp.z * width;
    this.uvs[v2] = u;
    this.uvs[v2 + 1] = 0;
    this.colors[v3] = color.r * opacity;
    this.colors[v3 + 1] = color.g * opacity;
    this.colors[v3 + 2] = color.b * opacity;
    this.alphas[base] = opacity;

    // Right vertex
    const w3 = (base + 1) * 3;
    const w2 = (base + 1) * 2;
    this.positions[w3] = pos.x - perp.x * width;
    this.positions[w3 + 1] = pos.y - perp.y * width;
    this.positions[w3 + 2] = pos.z - perp.z * width;
    this.uvs[w2] = u;
    this.uvs[w2 + 1] = 1;
    this.colors[w3] = color.r * opacity;
    this.colors[w3 + 1] = color.g * opacity;
    this.colors[w3 + 2] = color.b * opacity;
    this.alphas[base + 1] = opacity;
  }

  private writeQuad(base: number, prev: number, curr: number): void {
    // Triangle 1: prev_left → prev_right → curr_left
    this.indices[base] = prev;
    this.indices[base + 1] = prev + 1;
    this.indices[base + 2] = curr;
    // Triangle 2: prev_right → curr_right → curr_left
    this.indices[base + 3] = prev + 1;
    this.indices[base + 4] = curr + 1;
    this.indices[base + 5] = curr;
  }
}

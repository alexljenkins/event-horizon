import { Vector3 } from 'three';
import {
  ROCHE_BASE,
  ROCHE_SCALE,
  DISRUPTION_RATE,
  SCHWARZSCHILD_RADIUS,
  MU,
  DISK_INNER_EDGE,
  DISK_OUTER_EDGE,
} from '../constants.ts';
import type { CelestialBody } from './Body.ts';
import type { Pool } from './Pool.ts';
import type { Particles } from '../renderer/Particles.ts';
import type { RadialIntensityTexture } from '../renderer/RadialIntensityTexture.ts';

const _radial = new Vector3();
const _tangent = new Vector3();
const _normal = new Vector3();
const _fallback = new Vector3(0, 1, 0);
const _spawnPos = new Vector3();
const _spawnVel = new Vector3();

export interface AccretionFeed {
  mass: number;
  luminosity: number;
  sourceRadius: number;
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function getOrbitFrame(body: CelestialBody): void {
  _radial.copy(body.position).normalize();
  _tangent.copy(body.velocity).projectOnPlane(_radial);

  if (_tangent.lengthSq() < 1e-4) {
    _tangent.crossVectors(_fallback, _radial);
    if (_tangent.lengthSq() < 1e-4) {
      _tangent.set(-_radial.z, 0, _radial.x);
    }
  }

  _tangent.normalize();
  _normal.crossVectors(_tangent, _radial).normalize();
}

/** The distance at which this body will be tidally disrupted. */
export function rocheLimit(body: CelestialBody): number {
  return ROCHE_BASE - body.radius * ROCHE_SCALE;
}

/**
 * Strip matter from a body as it crosses its Roche limit.
 * Emits stripped mass as GPU particles instead of CPU-side fragment bodies.
 */
export function checkDisruption(
  body: CelestialBody,
  pool: Pool,
  particles: Particles,
  dt: number
): AccretionFeed | null {
  if (!body.intact || body.type === 'fragment' || body.type === 'disk') return null;

  const r = body.position.length();
  const roche = rocheLimit(body);

  if (r >= roche) {
    body.disruptionProgress = Math.max(0, body.disruptionProgress - dt * 0.2);
    body.massTransferRate = Math.max(0, body.massTransferRate - dt * 0.6);
    body.heat = Math.max(0, body.heat - dt * 0.3);
    return null;
  }

  const depth = clamp01((roche - r) / Math.max(roche - SCHWARZSCHILD_RADIUS, 1));
  const isStar = body.type === 'star';
  const depthRamp = 0.12 + depth * depth * (isStar ? 1.7 : 3.2) + depth * depth * depth * 1.8;
  const stripFraction =
    dt * DISRUPTION_RATE * (isStar ? 0.14 : 0.42) * depthRamp;
  const maxFraction = isStar ? 0.03 + depth * 0.2 : 0.08 + depth * 0.42;
  const massLoss = Math.min(body.mass * stripFraction, body.mass * maxFraction);

  if (massLoss <= 1e-4) {
    return null;
  }

  body.disruptionProgress = Math.max(body.disruptionProgress, depth);
  body.massTransferRate = massLoss / Math.max(dt, 1e-4);
  body.heat = Math.max(body.heat, isStar ? 0.42 + depth * 0.4 : 0.12 + depth * 0.18);
  body.luminosity = Math.max(body.luminosity, isStar ? 0.62 : 0.18 + depth * 0.12);
  body.spawnPulse = Math.max(body.spawnPulse, depth * 0.18);
  body.trailPhase += dt * (isStar ? 1.8 : 1.1);

  // Emit GPU particles for stripped matter
  getOrbitFrame(body);
  const ejectionSpeed = Math.sqrt(MU / Math.max(r, 1)) * (0.08 + depth * 0.18);
  const heat = isStar ? 0.42 + depth * 0.5 : 0.12 + depth * 0.3;

  // Emit a handful of particles proportional to disruption depth
  const emitCount = Math.max(5, Math.round(5 + depth * 15));
  for (let i = 0; i < emitCount; i++) {
    // Random point on planet surface
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(2 * Math.random() - 1);
    const sinPhi = Math.sin(phi);
    _spawnPos.set(
      Math.cos(theta) * sinPhi,
      Math.cos(phi),
      Math.sin(theta) * sinPhi
    ).multiplyScalar(body.radius).add(body.position);

    // Surface normal for ejection direction (pointing away from body centre)
    _spawnVel.copy(_spawnPos).sub(body.position).normalize();
    // Add body velocity + outward ejection impulse + small tangential jitter
    _spawnVel
      .multiplyScalar(ejectionSpeed * (0.5 + Math.random() * 0.8))
      .add(body.velocity)
      .addScaledVector(_tangent, (Math.random() - 0.5) * ejectionSpeed * 0.3)
      .addScaledVector(_normal, (Math.random() - 0.5) * ejectionSpeed * 0.1);

    particles.emit(_spawnPos, _spawnVel, heat * (0.7 + Math.random() * 0.6));
  }

  const preLossMass = body.mass;
  body.mass = Math.max(0, body.mass - massLoss);

  if (preLossMass > 0) {
    const massRatio = body.mass / preLossMass;
    body.radius *= Math.pow(Math.max(massRatio, 0.001), isStar ? 0.72 : 0.55);
  }

  const minMass = isStar ? 0.006 : 0.003;
  const minRadius = isStar ? 0.08 : 0.06;
  if (body.mass <= minMass || body.radius <= minRadius) {
    const feed = {
      mass: body.mass * (isStar ? 1.0 : 0.55),
      luminosity: isStar ? 1.0 : 0.18,
      sourceRadius: r,
    };
    body.intact = false;
    pool.release(body);
    return feed;
  }

  return {
    mass: massLoss * (isStar ? 0.78 : 0.55),
    luminosity: isStar ? 1.0 : 0.12,
    sourceRadius: r,
  };
}

/**
 * Siphon light from a star as it approaches the black hole.
 * Drives body.luminosityDrain from 0 → 1 and writes a cascade pulse
 * to the radial intensity texture.
 */
export function updateStarLightDrain(
  body: CelestialBody,
  radialTex: RadialIntensityTexture,
  dt: number,
): void {
  if (body.type !== 'star' || !body.active || body.held) return;

  const dist = body.position.length();
  const captureThreshold = rocheLimit(body) * 1.5; // stars affected at larger distance

  if (dist > captureThreshold) return;

  // Drain rate increases as star gets closer (quadratic)
  const proximity = 1 - (dist / captureThreshold);
  const drainRate = proximity * proximity * 2.0 * dt;
  body.luminosityDrain = Math.min(1, body.luminosityDrain + drainRate);

  // Write cascade to radial texture — fast sweep from outer to inner
  const cascadeProgress = body.luminosityDrain;
  // cascadeRadius sweeps inward as drain progresses
  const cascadeRadius = DISK_OUTER_EDGE - cascadeProgress * (DISK_OUTER_EDGE - DISK_INNER_EDGE);
  const cascadeWidth = (DISK_OUTER_EDGE - DISK_INNER_EDGE) * 0.15;

  // Write a gaussian pulse at the cascade front
  for (let i = 0; i < 40; i++) {
    const r = cascadeRadius + (i - 20) * (cascadeWidth / 10);
    const gaussian = Math.exp(-0.5 * ((i - 20) / 6) ** 2);
    radialTex.addHeatAtRadius(r, DISK_INNER_EDGE, DISK_OUTER_EDGE, gaussian * 2.5 * drainRate);
  }

  // Star fully drained — deactivate
  if (body.luminosityDrain >= 1) {
    body.active = false;
    body.radius = 0;
  }
}

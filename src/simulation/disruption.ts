import { Vector3 } from 'three';
import {
  ROCHE_BASE,
  ROCHE_SCALE,
  DISRUPTION_RATE,
  MAX_FRAGMENTS,
  FRAGMENT_SPREAD_MIN,
  FRAGMENT_SPREAD_MAX,
  SCHWARZSCHILD_RADIUS,
  DISK_CAPTURE_RADIUS,
  DISK_PERTURBATION,
  DISK_TRANSITION_AGE,
  MAX_DISK_AGE,
  MU,
} from '../constants.ts';
import type { CelestialBody } from './Body.ts';
import type { Pool } from './Pool.ts';
import { computeGravity } from './gravity.ts';

const _accel = new Vector3();
const _radial = new Vector3();
const _tangent = new Vector3();
const _normal = new Vector3();
const _offset = new Vector3();
const _fallback = new Vector3(0, 1, 0);

export interface AccretionFeed {
  mass: number;
  luminosity: number;
  sourceRadius: number;
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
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

function spawnStreamParticles(
  body: CelestialBody,
  pool: Pool,
  massLoss: number,
  depth: number
): void {
  getOrbitFrame(body);

  const isStar = body.type === 'star';
  const spawnCount = 1;
  const inwardSpeed = Math.sqrt(MU / Math.max(body.position.length(), 1));

  for (let i = 0; i < spawnCount; i++) {
    const frag = pool.acquire();
    if (!frag) break;

    const along = 0.0;
    const inwardOffset = body.radius * (isStar ? 0.42 : 0.34);
    const tangentialLag = body.radius * (isStar ? 0.16 : 0.08);
    const thickness = isStar ? body.radius * 0.01 : body.radius * 0.03;

    frag.position.copy(body.position);
    // Emit from inside the BH-facing side of the body, not from outside it.
    frag.position.addScaledVector(_radial, -inwardOffset);
    frag.position.addScaledVector(_tangent, -tangentialLag);
    frag.position.addScaledVector(_normal, (Math.random() - 0.5) * thickness);

    const jitter =
      FRAGMENT_SPREAD_MIN + Math.random() * (FRAGMENT_SPREAD_MAX - FRAGMENT_SPREAD_MIN);
    _offset
      .copy(_tangent)
      .multiplyScalar((Math.random() - 0.5) * (isStar ? jitter * 0.06 : jitter * 0.1))
      .addScaledVector(_normal, (Math.random() - 0.5) * (isStar ? jitter * 0.02 : jitter * 0.05));

    frag.velocity.copy(body.velocity);
    frag.velocity.addScaledVector(
      _radial,
      -inwardSpeed * (isStar ? 0.24 + depth * 0.42 : 0.18 + depth * 0.48)
    );
    frag.velocity.add(_offset);

    computeGravity(frag.position, _accel);
    frag.acceleration.copy(_accel);

    frag.mass = Math.max(0.002, massLoss);
    frag.radius = Math.max(isStar ? 0.38 : 0.3, body.radius * (isStar ? 0.045 : 0.04));
    frag.type = isStar || depth > 0.18 ? 'disk' : 'fragment';
    frag.color.copy(body.color);
    if (isStar) {
      frag.color.lerp(body.color.clone().setRGB(1.0, 0.72, 0.3), 0.45);
    }
    frag.opacity = isStar ? 0.9 : 0.55;
    frag.intact = false;
    frag.age = 0;
    frag.held = false;
    frag.spawnPulse = 0;
    frag.disruptionProgress = depth;
    frag.massTransferRate = body.massTransferRate;
    frag.luminosity = isStar ? 0.88 : 0.08 + depth * 0.08;
    frag.heat = body.heat;
    frag.trailPhase = body.trailPhase + along * Math.PI * 0.6;
    frag.streamId = isStar ? body.poolIndex : -1;
  }
}

/** The distance at which this body will be tidally disrupted. */
export function rocheLimit(body: CelestialBody): number {
  return ROCHE_BASE - body.radius * ROCHE_SCALE;
}

/**
 * Strip matter from a body as it crosses its Roche limit.
 */
export function checkDisruption(
  body: CelestialBody,
  pool: Pool,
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

  spawnStreamParticles(body, pool, massLoss, depth);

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
 * Evolve debris into a flattened, accreting stream.
 */
export function updateFragmentLifecycle(body: CelestialBody, dt: number): AccretionFeed | null {
  if (body.type !== 'fragment' && body.type !== 'disk') return null;

  if (body.type === 'fragment' && body.age >= DISK_TRANSITION_AGE) {
    body.type = 'disk';
    body.luminosity = Math.max(body.luminosity, 0.26);
    body.opacity = Math.max(body.opacity, 0.45);
  }

  getOrbitFrame(body);

  const r = body.position.length();
  const capture = 1 - smoothstep(SCHWARZSCHILD_RADIUS * 1.1, DISK_CAPTURE_RADIUS, r);
  const flattenStrength = body.type === 'disk' ? 7.5 : 4.5;

  body.velocity.y += (-body.position.y * flattenStrength - body.velocity.y * 1.8) * dt;
  body.velocity.addScaledVector(_radial, -(3.5 + capture * 12.0) * dt);

  const swirl = Math.sin(body.trailPhase + body.age * 0.08) * DISK_PERTURBATION;
  body.velocity.addScaledVector(_tangent, swirl * dt * 0.6);
  body.velocity.addScaledVector(_normal, swirl * dt * 0.15);

  body.disruptionProgress = Math.min(1, body.disruptionProgress + dt * (body.type === 'disk' ? 0.9 : 0.45));
  body.heat = Math.max(0, body.heat - dt * 0.22);
  body.luminosity = Math.max(0, body.luminosity - dt * (body.type === 'disk' ? 0.035 : 0.02));
  body.radius *= 1 - dt * (body.type === 'disk' ? 0.12 : 0.05);

  const life = clamp01(1 - body.age / MAX_DISK_AGE);
  const glowFloor = body.type === 'disk' ? 0.12 : 0.1;
  body.opacity = Math.max(0, glowFloor + body.luminosity * 0.75 + capture * 0.2) * life;

  const captureFraction = dt * (0.08 + capture * (body.type === 'disk' ? 1.1 : 0.85));
  const capturedMass = Math.min(body.mass, body.mass * captureFraction);
  body.mass = Math.max(0, body.mass - capturedMass);

  if (capturedMass <= 1e-4) {
    return null;
  }

  return {
    mass: capturedMass,
    luminosity: Math.min(1, body.luminosity + capture * 0.7 + (body.type === 'disk' ? 0.18 : 0)),
    sourceRadius: r,
  };
}

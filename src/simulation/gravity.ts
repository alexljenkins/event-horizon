import { Vector3 } from 'three';
import { MU, SOFTENING, DRAG_PLANET, DRAG_FRAGMENT, DRAG_DISK } from '../constants.ts';
import type { CelestialBody } from './Body.ts';

const _dir = new Vector3();

/**
 * Compute gravitational acceleration toward origin (black hole).
 * a = -MU / (r² + softening²) * r̂
 */
export function computeGravity(position: Vector3, out: Vector3): Vector3 {
  _dir.copy(position).negate(); // direction toward origin
  const r = position.length();
  const rSq = r * r + SOFTENING * SOFTENING;
  const aMag = MU / rSq;
  out.copy(_dir).normalize().multiplyScalar(aMag);
  return out;
}

/**
 * Velocity Verlet integration step for a single body.
 * Symplectic — conserves energy, stable orbits.
 */
export function verletStep(body: CelestialBody, dt: number): void {
  const { position, velocity, acceleration } = body;

  // 1. Half-step velocity
  velocity.addScaledVector(acceleration, dt * 0.5);

  // 2. Full-step position
  position.addScaledVector(velocity, dt);

  // 3. Compute new acceleration at new position
  computeGravity(position, acceleration);

  // 4. Complete velocity step
  velocity.addScaledVector(acceleration, dt * 0.5);

  // 5. Apply drag
  const drag =
    body.type === 'disk' ? DRAG_DISK : body.type === 'fragment' ? DRAG_FRAGMENT : DRAG_PLANET;
  velocity.multiplyScalar(drag);
}

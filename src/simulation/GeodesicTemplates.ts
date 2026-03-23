import { Vector3 } from 'three';
import { RS } from '../constants';

export interface GeodesicTemplate {
  startRadius: number;  // Starting distance from BH (world units)
  points: Vector3[];    // Positions along the path
  totalLength: number;  // Total arc length
}

/**
 * Integrate a single geodesic trajectory using the Schwarzschild
 * "Newtonian force trick": F = -1.5 * h² * r / |r|^5
 * where h² is the conserved angular momentum squared.
 *
 * Uses leapfrog integration for ~200 steps at dt=0.5.
 * Stops early if the particle crosses the event horizon (|pos| < RS).
 */
function integrateGeodesic(startRadius: number, inwardBias: number): Vector3[] {
  const pos = new Vector3(startRadius, 0, 0);

  // Keplerian-ish speed
  const speed = Math.sqrt(0.5 * RS / startRadius);

  // Tangential direction (CCW in x-y plane): (0, 1, 0) cross (1, 0, 0) → perpendicular to x-axis
  // Velocity = tangential component + inward (negative-x) component
  const tangentialFraction = 1.0 - inwardBias;
  const vel = new Vector3(
    -inwardBias * speed,
    tangentialFraction * speed,
    0,
  );

  // Conserved angular momentum: h = pos × vel
  const h = new Vector3().crossVectors(pos, vel);
  const h2 = h.dot(h);

  const points: Vector3[] = [pos.clone()];

  const dt = 0.5;
  const steps = 200;

  for (let i = 0; i < steps; i++) {
    // Leapfrog step 1: advance position
    pos.addScaledVector(vel, dt);

    const r2 = pos.dot(pos);
    const r = Math.sqrt(r2);

    // Stop if we've crossed the event horizon
    if (r < RS) {
      break;
    }

    // Leapfrog step 2: compute acceleration using Schwarzschild effective potential gradient
    // accel = -1.5 * h² * pos / |pos|^5
    const r5 = r2 * r2 * r;
    const accelScale = -1.5 * h2 / r5;
    vel.addScaledVector(pos, accelScale * dt);

    points.push(pos.clone());
  }

  return points;
}

/**
 * Pre-compute a library of 64 geodesic trajectories (8 radii × 8 inward biases).
 */
export function buildGeodesicTemplates(): GeodesicTemplate[] {
  const startRadii = [180, 200, 220, 240, 260, 280, 300, 350];
  const inwardBiases = [0.1, 0.15, 0.2, 0.25, 0.3, 0.35, 0.4, 0.5];

  const templates: GeodesicTemplate[] = [];

  for (const startRadius of startRadii) {
    for (const inwardBias of inwardBiases) {
      const points = integrateGeodesic(startRadius, inwardBias);

      // Compute total arc length by summing segment lengths
      let totalLength = 0;
      for (let i = 1; i < points.length; i++) {
        totalLength += points[i].distanceTo(points[i - 1]);
      }

      templates.push({ startRadius, points, totalLength });
    }
  }

  return templates;
}

/**
 * Find the template whose startRadius is closest to the given radius.
 * Uses a simple linear scan.
 */
export function findNearestTemplate(
  templates: GeodesicTemplate[],
  radius: number,
): GeodesicTemplate {
  let best = templates[0];
  let bestDist = Math.abs(best.startRadius - radius);

  for (let i = 1; i < templates.length; i++) {
    const dist = Math.abs(templates[i].startRadius - radius);
    if (dist < bestDist) {
      bestDist = dist;
      best = templates[i];
    }
  }

  return best;
}

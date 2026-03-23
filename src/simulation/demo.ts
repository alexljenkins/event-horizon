import { Vector3 } from 'three';
import { MU } from '../constants.ts';
import type { Simulation } from './Simulation.ts';

function circularVelocity(position: Vector3, direction: number = 1, scale: number = 1): Vector3 {
  const r = position.length();
  const radial = position.clone().normalize();
  const tangent = new Vector3(-radial.z, 0, radial.x).normalize();
  return tangent.multiplyScalar(Math.sqrt(MU / Math.max(r, 1)) * scale * direction);
}

function spawnPlanet(simulation: Simulation): void {
  const position = new Vector3(175, 1.4, 55);
  simulation.spawnBody(position, circularVelocity(position, 1, 0.98), 12, 1.4, 0x7aa3ff, 'planet');
}

function spawnStar(simulation: Simulation): void {
  const position = new Vector3(-165, 2.2, 40);
  simulation.spawnBody(position, circularVelocity(position, 1, 0.94), 18, 3.8, 0xffdc96, 'star');
}

function spawnAccretionShowcase(simulation: Simulation): void {
  const starA = new Vector3(118, 0.8, 35);
  simulation.spawnBody(starA, circularVelocity(starA, 1, 0.9), 24, 5.2, 0xffd8b5, 'star');

  const starB = new Vector3(-132, -0.2, 24);
  simulation.spawnBody(starB, circularVelocity(starB, 1, 0.92), 20, 4.2, 0xffc48a, 'star');

  const planet = new Vector3(168, 0.6, 72);
  simulation.spawnBody(planet, circularVelocity(planet, 1, 0.97), 11, 1.2, 0x86b4ff, 'planet');
}

export function setupDemo(simulation: Simulation): void {
  const demo = new URLSearchParams(window.location.search).get('demo');
  if (!demo) return;

  requestAnimationFrame(() => {
    if (demo === 'planet') {
      spawnPlanet(simulation);
      return;
    }

    if (demo === 'star') {
      spawnStar(simulation);
      return;
    }

    if (demo === 'accretion') {
      spawnAccretionShowcase(simulation);
    }
  });
}

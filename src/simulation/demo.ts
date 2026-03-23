import { Vector3 } from 'three';
import { MU } from '../constants.ts';
import type { Simulation } from './Simulation.ts';
import { randomPlanetColor, randomStarColor, type Theme } from '../theme/ThemeGenerator.ts';

function circularVelocity(position: Vector3, direction: number = 1, scale: number = 1): Vector3 {
  const r = position.length();
  const radial = position.clone().normalize();
  const tangent = new Vector3(-radial.z, 0, radial.x).normalize();
  return tangent.multiplyScalar(Math.sqrt(MU / Math.max(r, 1)) * scale * direction);
}

function spawnPlanet(simulation: Simulation, theme: Theme): void {
  const position = new Vector3(175, 1.4, 55);
  simulation.spawnBody(position, circularVelocity(position, 1, 0.98), 12, 1.4, randomPlanetColor(theme).getHex(), 'planet');
}

function spawnStar(simulation: Simulation, theme: Theme): void {
  const position = new Vector3(-165, 2.2, 40);
  simulation.spawnBody(position, circularVelocity(position, 1, 0.94), 18, 3.8, randomStarColor(theme).getHex(), 'star');
}

function spawnAccretionShowcase(simulation: Simulation, theme: Theme): void {
  const starA = new Vector3(118, 0.8, 35);
  simulation.spawnBody(starA, circularVelocity(starA, 1, 0.9), 24, 5.2, randomStarColor(theme).getHex(), 'star');

  const starB = new Vector3(-132, -0.2, 24);
  simulation.spawnBody(starB, circularVelocity(starB, 1, 0.92), 20, 4.2, randomStarColor(theme).getHex(), 'star');

  const planet = new Vector3(168, 0.6, 72);
  simulation.spawnBody(planet, circularVelocity(planet, 1, 0.97), 11, 1.2, randomPlanetColor(theme).getHex(), 'planet');
}

export function setupDemo(simulation: Simulation, theme: Theme): void {
  const demo = new URLSearchParams(window.location.search).get('demo');
  if (!demo) return;

  requestAnimationFrame(() => {
    if (demo === 'planet') {
      spawnPlanet(simulation, theme);
      return;
    }

    if (demo === 'star') {
      spawnStar(simulation, theme);
      return;
    }

    if (demo === 'showcase') {
      spawnPlanet(simulation, theme);
      spawnStar(simulation, theme);
      return;
    }

    if (demo === 'accretion') {
      spawnAccretionShowcase(simulation, theme);
    }
  });
}

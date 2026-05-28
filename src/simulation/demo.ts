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
  const position = new Vector3(800, 1.4, 250);
  simulation.spawnBody(position, circularVelocity(position, 1, 0.98), 18, 1.4, randomPlanetColor(theme).getHex(), 'planet');
}

function spawnStar(simulation: Simulation, theme: Theme): void {
  const position = new Vector3(-750, 2.2, 200);
  simulation.spawnBody(position, circularVelocity(position, 1, 0.94), 28, 3.8, randomStarColor(theme).getHex(), 'star');
}

function spawnAccretionShowcase(simulation: Simulation, theme: Theme): void {
  // 4 stars
  for (let i = 0; i < 4; i++) {
    const angle = (i / 4) * Math.PI * 2 + Math.random() * 0.5;
    const r = 700 + Math.random() * 400;
    const position = new Vector3(Math.cos(angle) * r, (Math.random() - 0.5) * 40, Math.sin(angle) * r);
    simulation.spawnBody(
      position, 
      circularVelocity(position, 1, 0.92 + Math.random() * 0.05), 
      25 + Math.random() * 10, 
      4.0 + Math.random() * 2, 
      randomStarColor(theme).getHex(), 
      'star'
    );
  }

  // 40 planets
  for (let i = 0; i < 40; i++) {
    const angle = Math.random() * Math.PI * 2;
    const r = 400 + Math.random() * 1000;
    const position = new Vector3(Math.cos(angle) * r, (Math.random() - 0.5) * 20, Math.sin(angle) * r);
    simulation.spawnBody(
      position, 
      circularVelocity(position, Math.random() > 0.15 ? 1 : -1, 0.95 + Math.random() * 0.08), 
      12 + Math.random() * 8, 
      1.0 + Math.random(), 
      randomPlanetColor(theme).getHex(), 
      'planet'
    );
  }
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

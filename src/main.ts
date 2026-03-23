import { SceneManager } from './renderer/SceneManager.ts';
import { Bodies } from './renderer/Bodies.ts';
import { Particles } from './renderer/Particles.ts';
import { StarStream } from './renderer/StarStream.ts';
import { Starfield } from './renderer/Starfield.ts';
import { Simulation } from './simulation/Simulation.ts';
import { setupDemo } from './simulation/demo.ts';
import { InputHandler } from './input/InputHandler.ts';
import { generateTheme } from './theme/ThemeGenerator.ts';
import { buildGeodesicTemplates } from './simulation/GeodesicTemplates.ts';

// ─── Initialize ────────────────────────────────────────────
const theme = generateTheme();
const container = document.getElementById('app')!;
const sceneManager = new SceneManager(container, theme);
const { scene, camera, bloomPass, rayTracer } = sceneManager;

// Pre-compute geodesic templates for particle paths
const templates = buildGeodesicTemplates();

// New particle system (self-managing, GPU-ready)
const particles = new Particles(templates, theme, scene);

// Simulation — pass particles for disruption emission
const simulation = new Simulation();
simulation.particles = particles;
simulation.radialTexture = rayTracer.radialTexture;

setupDemo(simulation, theme);

// Scene objects
const bodies = new Bodies(scene);
const starStream = new StarStream(scene);
const starfield = new Starfield(scene);
scene.add(starfield.points);

// Input
const input = new InputHandler(simulation, camera, sceneManager.renderer.domElement, theme);

// ─── Hint auto-hide ────────────────────────────────────────
setTimeout(() => {
  const hint = document.getElementById('hint');
  if (hint && !hint.classList.contains('hidden')) {
    hint.classList.add('hidden');
  }
}, 5000);

// ─── Game Loop ─────────────────────────────────────────────
let lastTime = performance.now();
let elapsedTime = 0;

function animate(): void {
  requestAnimationFrame(animate);
  const now = performance.now();
  const delta = (now - lastTime) / 1000;
  lastTime = now;
  elapsedTime += delta;

  input.update();
  simulation.update(delta);

  // New: update GPU particles and write to radial texture
  particles.update(delta);
  particles.writeRadialIntensity(rayTracer.radialTexture);

  // Sync renderers
  bodies.sync(simulation, elapsedTime);
  starStream.sync(simulation, camera, elapsedTime);

  const hasActivity = rayTracer.radialTexture.hasActivity();
  bloomPass.strength = hasActivity ? 0.4 : 0.0;
  bloomPass.radius = 0.92;
  bloomPass.threshold = 0.2;

  sceneManager.render(simulation.diskBrightness);
}

animate();

import { SceneManager } from './renderer/SceneManager.ts';
import { RayTracer } from './renderer/RayTracer.ts';
import { BlackHole } from './renderer/BlackHole.ts';
import { AccretionDisk } from './renderer/AccretionDisk.ts';
import { Bodies } from './renderer/Bodies.ts';
import { Particles } from './renderer/Particles.ts';
import { StarStream } from './renderer/StarStream.ts';
import { Simulation } from './simulation/Simulation.ts';
import { setupDemo } from './simulation/demo.ts';
import { InputHandler } from './input/InputHandler.ts';
import { generateTheme } from './theme/ThemeGenerator.ts';
import { WebGLRenderer } from 'three';

// ─── Initialize ────────────────────────────────────────────
const theme = generateTheme();

const container = document.getElementById('app')!;

// Bootstrap renderer early so RayTracer can size its render target
const bootstrapRenderer = new WebGLRenderer();
bootstrapRenderer.setSize(window.innerWidth, window.innerHeight);
const rayTracer = new RayTracer(bootstrapRenderer, theme);
bootstrapRenderer.dispose();

const sceneManager = new SceneManager(container, rayTracer);
const { scene, camera, bloomPass } = sceneManager;

// Scene objects
const blackHole = new BlackHole();
scene.add(blackHole.group);
const accretionDisk = new AccretionDisk();
scene.add(accretionDisk.group);
const bodies = new Bodies(scene);
const particles = new Particles(scene);
const starStream = new StarStream(scene);

// Simulation
const simulation = new Simulation();
setupDemo(simulation, theme);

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
  const delta = (now - lastTime) / 1000; // seconds
  lastTime = now;
  elapsedTime += delta;

  // Input (hold-to-grow)
  input.update();

  // Physics
  simulation.update(delta);

  // Sync renderers with simulation state
  bodies.sync(simulation, elapsedTime);
  particles.sync(simulation);
  starStream.sync(simulation, camera, elapsedTime);

  // Update black hole and accretion disk visuals
  blackHole.update(simulation.diskInnerGlow, simulation.diskHaloGlow);
  accretionDisk.update(simulation, elapsedTime, camera);

  // Keep bloom soft so the accretion front grows smoothly instead of blowing out.
  bloomPass.strength = simulation.diskBrightness > 0.01 ? 0.08 + simulation.diskBrightness * 0.52 : 0.0;
  bloomPass.radius = 0.92;
  bloomPass.threshold = 0.3;

  // Render with post-processing
  sceneManager.render(simulation.diskBrightness);
}

animate();

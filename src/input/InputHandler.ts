import * as THREE from 'three';
import type { Simulation } from '../simulation/Simulation.ts';
import type { CelestialBody } from '../simulation/Body.ts';
import { computeGravity } from '../simulation/gravity.ts';
import {
  MU,
  MIN_SPAWN_RADIUS,
  DEFAULT_PLANET_RADIUS,
  DEFAULT_PLANET_MASS,
  ORBIT_FRACTION_MIN,
  ORBIT_FRACTION_MAX,
  CCW_BIAS,
  HOLD_THRESHOLD_MS,
  GROWTH_RATE,
  MAX_PLANET_RADIUS,
  STAR_THRESHOLD_RADIUS,
  STAR_CHANCE_PER_FRAME,
} from '../constants.ts';
import { randomPlanetColor, randomStarColor, type Theme } from '../theme/ThemeGenerator.ts';

const _raycaster = new THREE.Raycaster();
const _mouse = new THREE.Vector2();
const _plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0); // XZ plane at y=0
const _intersection = new THREE.Vector3();
const _accel = new THREE.Vector3();

export class InputHandler {
  private simulation: Simulation;
  private camera: THREE.PerspectiveCamera;
  private domElement: HTMLElement;
  private theme: Theme;

  private isHolding = false;
  private holdStartTime = 0;
  private holdBody: CelestialBody | null = null;
  private holdSpawnPos = new THREE.Vector3();

  private hintHidden = false;

  private blueGiantColor: THREE.Color;
  private mainSeqColor: THREE.Color;
  private redDwarfColor: THREE.Color;

  constructor(
    simulation: Simulation,
    camera: THREE.PerspectiveCamera,
    domElement: HTMLElement,
    theme: Theme
  ) {
    this.simulation = simulation;
    this.camera = camera;
    this.domElement = domElement;
    this.theme = theme;

    // Pre-allocate Color instances for star type lerping
    this.blueGiantColor = new THREE.Color().setHSL(
      ((this.theme.complementaryHue + 210) % 360) / 360, 0.6, 0.82
    );
    this.mainSeqColor = new THREE.Color().setHSL(this.theme.baseHue / 360, 0.15, 0.95);
    this.redDwarfColor = new THREE.Color().setHSL(
      ((this.theme.complementaryHue + 20) % 360) / 360, 0.75, 0.60
    );

    domElement.addEventListener('mousedown', this.onMouseDown);
    domElement.addEventListener('mouseup', this.onMouseUp);
    domElement.addEventListener('mouseleave', this.onMouseUp);

    // Prevent context menu on right-click (used for orbit)
    domElement.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  private hideHint(): void {
    if (!this.hintHidden) {
      this.hintHidden = true;
      const hint = document.getElementById('hint');
      if (hint) hint.classList.add('hidden');
    }
  }

  private onMouseDown = (e: MouseEvent): void => {
    // Only left-click spawns
    if (e.button !== 0) return;

    this.hideHint();

    // Raycast to XZ plane
    _mouse.x = (e.clientX / window.innerWidth) * 2 - 1;
    _mouse.y = -(e.clientY / window.innerHeight) * 2 + 1;

    _raycaster.setFromCamera(_mouse, this.camera);
    const hit = _raycaster.ray.intersectPlane(_plane, _intersection);
    
    // If we clicked above the horizon, project the ray out to a fixed distance
    if (!hit) {
      _raycaster.ray.at(1500, _intersection);
      _intersection.y = 0; // Flatten to XZ plane
    }

    // Clamp spawn position to minimum radius
    const r = _intersection.length();
    if (r < MIN_SPAWN_RADIUS) {
      if (r < 0.001) _intersection.set(1, 0, 0); // prevent NaN
      _intersection.normalize().multiplyScalar(MIN_SPAWN_RADIUS);
    }

    // Keep new bodies close to the disk plane so the first orbit reads clearly.
    _intersection.y = (Math.random() - 0.5) * 0.8;

    this.holdSpawnPos.copy(_intersection);

    // Pick color
    const colorHex = randomPlanetColor(this.theme).getHex();

    // Spawn planet (initially held/pinned)
    const body = this.simulation.spawnBody(
      _intersection.clone(),
      new THREE.Vector3(0, 0, 0), // No velocity while held
      DEFAULT_PLANET_RADIUS,
      DEFAULT_PLANET_MASS,
      colorHex,
      'planet',
      true // held
    );

    if (!body) return;

    this.isHolding = true;
    this.holdStartTime = performance.now();
    this.holdBody = body;
    body.spawnPulse = 2.5; // Make it pop visibly when spawned
    body.luminosity = 0.5;
  };

  private onMouseUp = (_e: MouseEvent): void => {
    if (!this.isHolding || !this.holdBody) return;

    const body = this.holdBody;
    this.isHolding = false;
    this.holdBody = null;

    // Release: give it orbital velocity
    body.held = false;

    const pos = body.position;
    const r = pos.length();

    // Tangent vector in XZ plane (perpendicular to radial)
    const radial = pos.clone().normalize();
    const tangent = new THREE.Vector3(-radial.z, 0, radial.x);

    // Orbital speed: fraction of circular velocity
    const orbitFraction =
      ORBIT_FRACTION_MIN + Math.random() * (ORBIT_FRACTION_MAX - ORBIT_FRACTION_MIN);
    const vCirc = Math.sqrt(MU / Math.max(r, 1));
    const speed = vCirc * orbitFraction;

    // Direction bias (mostly CCW for coherent disk)
    const direction = Math.random() < CCW_BIAS ? 1 : -1;

    body.velocity.copy(tangent).multiplyScalar(speed * direction);
    body.spawnPulse = Math.max(body.spawnPulse, body.type === 'star' ? 1.4 : 1.0);
    body.luminosity = body.type === 'star' ? 0.52 : 0.02;
    computeGravity(body.position, _accel);
    body.acceleration.copy(_accel);
  };

  /** Call each frame to handle hold-to-grow logic */
  update(): void {
    if (!this.isHolding || !this.holdBody) return;

    const elapsed = (performance.now() - this.holdStartTime) / 1000; // seconds

    // Only grow after threshold
    if (elapsed < HOLD_THRESHOLD_MS / 1000) return;

    const growTime = elapsed - HOLD_THRESHOLD_MS / 1000;
    const body = this.holdBody;

    // Grow radius aggressively enough that the held body feels responsive.
    body.radius = Math.min(DEFAULT_PLANET_RADIUS + growTime * GROWTH_RATE, MAX_PLANET_RADIUS);

    // Scale mass with area
    body.mass = (body.radius / DEFAULT_PLANET_RADIUS) ** 2;

    // Pulsing preview so the user gets immediate feedback while holding.
    const pulse = 1.0 + Math.sin(growTime * 12.0) * 0.06;
    body.radius *= pulse;
    body.spawnPulse = Math.max(body.spawnPulse, 0.65 + Math.sin(growTime * 10.0) * 0.15);

    // Star conversion check
    if (body.radius >= STAR_THRESHOLD_RADIUS && body.type !== 'star') {
      if (this.simulation.canSpawnStar(body) && Math.random() < STAR_CHANCE_PER_FRAME) {
        body.type = 'star';
        body.color.copy(randomStarColor(this.theme));
        body.luminosity = 0.42;
      }
    }

    // Brighten color toward white as it grows
    if (body.type === 'planet') {
      const t =
        Math.min((body.radius - DEFAULT_PLANET_RADIUS) / (MAX_PLANET_RADIUS - DEFAULT_PLANET_RADIUS), 1) *
        0.08;
      body.color.lerp(new THREE.Color(0xf2ede6), t);
      body.heat = t * 0.03;
      body.luminosity = Math.max(body.luminosity, 0.02);
    } else if (body.type === 'star') {
      // Different star types based on size — use theme-derived bright colors
      if (body.radius > MAX_PLANET_RADIUS * 0.8) {
        // Blue giant: bright, shifted toward complementary hue
        body.color.lerp(this.blueGiantColor, 0.05);
      } else if (body.radius > MAX_PLANET_RADIUS * 0.5) {
        // Yellow/White main sequence: near-white with base hue tint
        body.color.lerp(this.mainSeqColor, 0.05);
      } else {
        // Red dwarf: warm, deep tone from complementary hue
        body.color.lerp(this.redDwarfColor, 0.05);
      }
      body.heat = 0.42;
      body.luminosity = Math.min(0.72, 0.44 + growTime * 0.05);
    }
  }
}

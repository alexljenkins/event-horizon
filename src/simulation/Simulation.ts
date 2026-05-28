import { Vector3 } from 'three';
import {
  FIXED_DT,
  MAX_SUBSTEPS,
  SCHWARZSCHILD_RADIUS,
  MAX_DISTANCE,
  DISK_INNER,
  DISK_OUTER,
  BRIGHTNESS_RATE,
  MAX_ACTIVE_STARS,
  ACCRETION_DECAY,
  ACCRETION_INFLOW_SPEED,
  ACCRETION_RELAX_SPEED,
  MAX_DISK_BRIGHTNESS,
} from '../constants.ts';
import { Pool } from './Pool.ts';
import { verletStep, computeGravity } from './gravity.ts';
import { type AccretionFeed, checkDisruption, updateStarLightDrain } from './disruption.ts';
import type { CelestialBody } from './Body.ts';
import type { Particles } from '../renderer/Particles.ts';
import type { RadialIntensityTexture } from '../renderer/RadialIntensityTexture.ts';

const _accel = new Vector3();

export class Simulation {
  readonly pool: Pool;
  particles: Particles | null = null;
  radialTexture: RadialIntensityTexture | null = null;
  diskBrightness = 0;
  diskInnerGlow = 0;
  diskMidGlow = 0;
  diskOuterGlow = 0;
  diskHaloGlow = 0;
  accretionFront = DISK_OUTER;
  private accumulator = 0;
  private stellarHeat = 0;
  private dustHeat = 0;
  private frontTarget = DISK_OUTER;
  private accretionPulse = 0;

  // Bodies to release after iteration (avoids concurrent modification)
  private toRelease: CelestialBody[] = [];

  constructor(particles?: Particles) {
    this.pool = new Pool();
    if (particles) {
      this.particles = particles;
    }
  }

  update(frameDelta: number): void {
    // Accumulate real time, step in fixed increments
    this.accumulator += Math.min(frameDelta, 0.1); // Cap to avoid spiral of death

    let substeps = 0;
    while (this.accumulator >= FIXED_DT && substeps < MAX_SUBSTEPS) {
      this.step(FIXED_DT);
      this.accumulator -= FIXED_DT;
      substeps++;
    }

    const stellarCooling = Math.exp(-ACCRETION_DECAY * frameDelta);
    const dustCooling = Math.exp(-(ACCRETION_DECAY * 1.45) * frameDelta);
    this.stellarHeat *= stellarCooling;
    this.dustHeat *= dustCooling;
    this.accretionPulse = Math.max(0, this.accretionPulse - frameDelta * 0.6);

    if (this.stellarHeat + this.dustHeat > 0.006) {
      this.frontTarget = Math.max(
        DISK_INNER * 1.02,
        this.frontTarget -
          frameDelta * ACCRETION_INFLOW_SPEED * (0.28 + this.stellarHeat * 0.85 + this.dustHeat * 0.35)
      );
    } else {
      this.frontTarget = Math.min(DISK_OUTER, this.frontTarget + frameDelta * ACCRETION_RELAX_SPEED);
    }

    const response = Math.min(1, frameDelta * BRIGHTNESS_RATE);
    this.accretionFront += (this.frontTarget - this.accretionFront) * response;

    const inwardProgress =
      1 - (this.accretionFront - DISK_INNER) / Math.max(DISK_OUTER - DISK_INNER, 1);
    const inward = Math.min(1, Math.max(0, inwardProgress));

    const outerTarget = Math.min(
      MAX_DISK_BRIGHTNESS * 0.8,
      this.dustHeat * 0.15 + this.stellarHeat * 0.08
    );
    const midTarget = Math.min(
      MAX_DISK_BRIGHTNESS * 1.0,
      this.dustHeat * 0.12 + this.stellarHeat * (0.12 + inward * 0.25)
    );
    const innerTarget = Math.min(
      MAX_DISK_BRIGHTNESS * 1.2,
      this.stellarHeat * (0.15 + inward * 0.8) + this.dustHeat * inward * 0.15 + this.accretionPulse * 0.15
    );

    this.diskOuterGlow += (outerTarget - this.diskOuterGlow) * response;
    this.diskMidGlow += (midTarget - this.diskMidGlow) * response;
    this.diskInnerGlow += (innerTarget - this.diskInnerGlow) * response;
    this.diskHaloGlow = Math.min(
      MAX_DISK_BRIGHTNESS * 1.2,
      this.diskMidGlow * 0.7 + this.diskInnerGlow * 0.9
    );
    this.diskBrightness = Math.min(
      MAX_DISK_BRIGHTNESS * 1.2,
      this.diskOuterGlow * 0.3 + this.diskMidGlow * 0.5 + this.diskInnerGlow * 1.0
    );
  }

  private step(dt: number): void {
    this.toRelease.length = 0;

    this.pool.forEachActive((body) => {
      body.spawnPulse = Math.max(0, body.spawnPulse - dt * 0.85);

      // Skip held bodies (being grown by user)
      if (body.held) {
        body.age++;
        body.luminosity = Math.max(body.luminosity, body.type === 'star' ? 0.55 : 0.12);
        return;
      }

      // Physics integration
      verletStep(body, dt);

      // Update age
      body.age++;

      if (!body.active) return;

      const r = body.position.length();

      // Consumed by black hole
      if (r < SCHWARZSCHILD_RADIUS) {
        this.feedAccretion({
          mass: body.mass * (body.type === 'star' ? 0.9 : 0.15),
          luminosity: body.type === 'star' ? 1.0 : 0.12,
          sourceRadius: SCHWARZSCHILD_RADIUS,
        });
        this.toRelease.push(body);
        return;
      }

      // Escaped too far
      if (r > MAX_DISTANCE) {
        this.toRelease.push(body);
        return;
      }

      if (body.type === 'star' && r < DISK_OUTER) {
        this.feedAccretion({
          mass: body.mass * dt * (0.002 + Math.max(0, 1 - r / DISK_OUTER) * 0.008),
          luminosity: 0.58,
          sourceRadius: r,
        });
      }

      // Check tidal disruption (planets/stars only)
      if (body.type === 'planet' || body.type === 'star') {
        if (this.particles) {
          const disruptionFeed = checkDisruption(body, this.pool, this.particles, dt);
          if (disruptionFeed) {
            this.feedAccretion(disruptionFeed);
          }
        }
      }

      // Light-drain siphon for stars approaching the black hole
      if (body.type === 'star' && this.radialTexture) {
        updateStarLightDrain(body, this.radialTexture, dt);
      }
    });

    // Release bodies flagged for removal
    for (const body of this.toRelease) {
      this.pool.release(body);
    }
  }

  private feedAccretion(feed: AccretionFeed): void {
    if (feed.mass <= 0) return;

    const sourceRadius = Math.min(Math.max(feed.sourceRadius, DISK_INNER), DISK_OUTER);
    const luminousMass = feed.mass * Math.min(Math.max(feed.luminosity, 0), 1);
    const dustyMass = feed.mass - luminousMass;

    this.stellarHeat += luminousMass * 0.4;
    this.dustHeat += dustyMass * 0.15 + luminousMass * 0.03;
    this.accretionPulse = Math.min(1.2, this.accretionPulse + luminousMass * 0.15);
    this.frontTarget = Math.min(this.frontTarget, Math.max(DISK_INNER * 1.02, sourceRadius * 0.96));
  }

  getActiveStarCount(exclude?: CelestialBody): number {
    let count = 0;
    this.pool.forEachActive((body) => {
      if (body !== exclude && body.type === 'star') {
        count++;
      }
    });
    return count;
  }

  canSpawnStar(exclude?: CelestialBody): boolean {
    return this.getActiveStarCount(exclude) < MAX_ACTIVE_STARS;
  }

  /** Spawn a body at a position with initial orbital velocity */
  spawnBody(
    position: Vector3,
    velocity: Vector3,
    radius: number,
    mass: number,
    colorHex: number,
    type: 'planet' | 'star' = 'planet',
    held: boolean = false
  ): CelestialBody | null {
    if (type === 'star' && !this.canSpawnStar()) {
      return null;
    }

    const body = this.pool.acquire();
    if (!body) return null;

    body.position.copy(position);
    body.velocity.copy(velocity);
    body.radius = radius;
    body.mass = mass;
    body.type = type;
    body.color.setHex(colorHex);
    body.intact = true;
    body.held = held;
    body.opacity = 1;
    body.spawnPulse = 1;
    body.disruptionProgress = 0;
    body.massTransferRate = 0;
    body.luminosity = type === 'star' ? 0.38 : 0.0;
    body.heat = 0;
    body.trailPhase = Math.random() * Math.PI * 2;

    // Compute initial acceleration
    computeGravity(body.position, _accel);
    body.acceleration.copy(_accel);

    return body;
  }
}

import { Vector3, Color } from 'three';

export type BodyType = 'planet' | 'star' | 'fragment' | 'disk';

export interface CelestialBody {
  position: Vector3;
  velocity: Vector3;
  acceleration: Vector3;
  mass: number;
  radius: number;
  type: BodyType;
  color: Color;
  opacity: number;
  age: number;
  intact: boolean;
  active: boolean;
  poolIndex: number;
  // Used for held (spawning) bodies
  held: boolean;
  spawnPulse: number;
  disruptionProgress: number;
  massTransferRate: number;
  luminosity: number;
  heat: number;
  trailPhase: number;
  /** Source star poolIndex for ribbon rendering; -1 = not a star stream particle */
  streamId: number;
  /** 0–1 progress of star light being drained into BH. 0 = full brightness, 1 = dead. */
  luminosityDrain: number;
}

export function resetBody(body: CelestialBody): void {
  body.position.set(0, 0, 0);
  body.velocity.set(0, 0, 0);
  body.acceleration.set(0, 0, 0);
  body.mass = 0;
  body.radius = 0;
  body.type = 'planet';
  body.color.setHex(0xffffff);
  body.opacity = 1;
  body.age = 0;
  body.intact = true;
  body.active = false;
  body.held = false;
  body.spawnPulse = 0;
  body.disruptionProgress = 0;
  body.massTransferRate = 0;
  body.luminosity = 0;
  body.heat = 0;
  body.trailPhase = 0;
  body.streamId = -1;
  body.luminosityDrain = 0;
}

export function createBody(index: number): CelestialBody {
  return {
    position: new Vector3(),
    velocity: new Vector3(),
    acceleration: new Vector3(),
    mass: 0,
    radius: 0,
    type: 'planet',
    color: new Color(0xffffff),
    opacity: 1,
    age: 0,
    intact: true,
    active: false,
    poolIndex: index,
    held: false,
    spawnPulse: 0,
    disruptionProgress: 0,
    massTransferRate: 0,
    luminosity: 0,
    heat: 0,
    trailPhase: Math.random() * Math.PI * 2,
    streamId: -1,
    luminosityDrain: 0,
  };
}

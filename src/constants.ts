// ─── Gravity ───────────────────────────────────────────────
export const MU = 500000; // G × M_blackhole — gravitational parameter
export const BH_RADIUS = 30; // Visual event-horizon radius (world units)
export const SCHWARZSCHILD_RADIUS = 35; // Absorption boundary
export const SOFTENING = 5; // Prevents force singularity
export const DRAG_PLANET = 0.99998; // Near-lossless orbits for intact bodies
export const DRAG_FRAGMENT = 0.9995; // Mild angular-momentum loss for stripped chunks
export const DRAG_DISK = 0.9987; // Stronger viscous loss for hot gas near the hole

// ─── Integration ───────────────────────────────────────────
export const FIXED_DT = 1 / 60; // Physics timestep (seconds)
export const MAX_SUBSTEPS = 3; // Max physics steps per render frame

// ─── Spawning ──────────────────────────────────────────────
export const MIN_SPAWN_RADIUS = 170; // Min distance from BH for spawns (just outside Roche limit ~154)
export const DEFAULT_PLANET_RADIUS = 10.0; // Default planet radius
export const DEFAULT_PLANET_MASS = 1.0;
export const ORBIT_FRACTION_MIN = 0.94; // Fraction of circular velocity
export const ORBIT_FRACTION_MAX = 1.03;
export const CCW_BIAS = 0.7; // Probability of CCW orbit
export const MAX_ACTIVE_STARS = 4; // increased from 2 for richer multi-star scenes

// ─── Hold-to-Grow ──────────────────────────────────────────
export const HOLD_THRESHOLD_MS = 200; // ms before growth begins
export const GROWTH_RATE = 7.5; // world-units/s radius growth
export const MAX_PLANET_RADIUS = 24.0; // absolute max radius for held bodies
export const STAR_THRESHOLD_RADIUS = 14; // eligible for star conversion
export const STAR_CHANCE_PER_FRAME = 1.0; // deterministic once threshold is crossed

// ─── Tidal Disruption ──────────────────────────────────────
export const ROCHE_BASE = 160; // Base disruption distance
export const ROCHE_SCALE = 0.6; // Per-unit-radius reduction
export const DISRUPTION_RATE = 1.6; // Per-second stripping intensity
export const MAX_FRAGMENTS = 40; // Cap per disruption event
export const FRAGMENT_SPREAD_MIN = 0.8; // Tangential trail jitter (world-units/s)
export const FRAGMENT_SPREAD_MAX = 3.5;
export const DISK_TRANSITION_AGE = 36; // Frames before fragment → disk

// ─── Accretion Disk ────────────────────────────────────────
export const DISK_INNER = 31.5; // Bright inner edge hugs the black hole shadow
export const DISK_OUTER = 285; // More expansive, cinematic outer disk
export const DISK_CAPTURE_RADIUS = 120; // Where stripped gas begins glowing strongly
export const DISK_PERTURBATION = 0.12; // Subtle turbulence (world-units/s)
export const BRIGHTNESS_RATE = 2.4; // Response rate for accretion glow smoothing
export const ACCRETION_DECAY = 0.18; // Heat reservoir decay per second
export const ACCRETION_INFLOW_SPEED = 70; // How quickly the bright front moves inward
export const ACCRETION_RELAX_SPEED = 28; // How quickly the front drifts back outward
export const MAX_DISK_BRIGHTNESS = 0.54; // Epic but still below total bloom washout

// ─── Performance ───────────────────────────────────────────
export const POOL_SIZE = 100;
export const MAX_DISTANCE = 500; // Escape cull distance
export const MAX_DISK_AGE = 900; // 15s hard cap for disk particles

// ── Schwarzschild radii (in world units, relative to BH_RADIUS) ──
export const RS = 30; // Schwarzschild radius (world units)
export const PHOTON_SPHERE = 1.5 * RS;
export const ISCO_RADIUS = 3.0 * RS;
export const RING3_RADIUS = 4.0 * RS;
export const RING4_RADIUS = 5.0 * RS;
export const RING5_RADIUS = 6.0 * RS;
export const DISK_INNER_EDGE = PHOTON_SPHERE;
export const DISK_OUTER_EDGE = RING5_RADIUS * 1.5;
export const MAX_PARTICLES = 500_000;
export const PARTICLE_BYTES = 32;
export const RAY_STEPS = 120;
export const RAY_INCLINATION = 15;

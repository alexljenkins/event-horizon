// ─── Gravity ───────────────────────────────────────────────
export const MU = 1500000; // G × M_blackhole — gravitational parameter
export const BH_RADIUS = 80; // Visual event-horizon radius (world units)
export const SCHWARZSCHILD_RADIUS = 90; // Absorption boundary
export const SOFTENING = 10; // Prevents force singularity
export const DRAG_PLANET = 0.99998; // Near-lossless orbits for intact bodies
export const DRAG_FRAGMENT = 0.9995; // Mild angular-momentum loss for stripped chunks
export const DRAG_DISK = 0.9987; // Stronger viscous loss for hot gas near the hole

// ─── Integration ───────────────────────────────────────────
export const FIXED_DT = 1 / 60; // Physics timestep (seconds)
export const MAX_SUBSTEPS = 3; // Max physics steps per render frame

// ─── Spawning ──────────────────────────────────────────────
export const MIN_SPAWN_RADIUS = 300; // Min distance from BH for spawns
export const DEFAULT_PLANET_RADIUS = 15.0; // Default planet radius
export const DEFAULT_PLANET_MASS = 1.0;
export const ORBIT_FRACTION_MIN = 0.94; // Fraction of circular velocity
export const ORBIT_FRACTION_MAX = 1.03;
export const CCW_BIAS = 0.7; // Probability of CCW orbit
export const MAX_ACTIVE_STARS = 12; // increased from 6 for richer multi-star scenes

// ─── Hold-to-Grow ──────────────────────────────────────────
export const HOLD_THRESHOLD_MS = 200; // ms before growth begins
export const GROWTH_RATE = 12.0; // world-units/s radius growth
export const MAX_PLANET_RADIUS = 40.0; // absolute max radius for held bodies
export const STAR_THRESHOLD_RADIUS = 25; // eligible for star conversion
export const STAR_CHANCE_PER_FRAME = 1.0; // deterministic once threshold is crossed

// ─── Tidal Disruption ──────────────────────────────────────
export const ROCHE_BASE = 400; // Base disruption distance
export const ROCHE_SCALE = 0.6; // Per-unit-radius reduction
export const DISRUPTION_RATE = 2.0; // Per-second stripping intensity
export const MAX_FRAGMENTS = 60; // Cap per disruption event
export const FRAGMENT_SPREAD_MIN = 1.0; // Tangential trail jitter (world-units/s)
export const FRAGMENT_SPREAD_MAX = 4.5;
export const DISK_TRANSITION_AGE = 36; // Frames before fragment → disk

// ─── Accretion Disk ────────────────────────────────────────
export const DISK_INNER = 85; // Bright inner edge hugs the black hole shadow
export const DISK_OUTER = 1000; // More expansive, cinematic outer disk
export const DISK_CAPTURE_RADIUS = 350; // Where stripped gas begins glowing strongly
export const DISK_PERTURBATION = 0.15; // Subtle turbulence (world-units/s)
export const BRIGHTNESS_RATE = 2.4; // Response rate for accretion glow smoothing
export const ACCRETION_DECAY = 0.12; // Heat reservoir decay per second
export const ACCRETION_INFLOW_SPEED = 150; // How quickly the bright front moves inward
export const ACCRETION_RELAX_SPEED = 60; // How quickly the front drifts back outward
export const MAX_DISK_BRIGHTNESS = 1.0; // Epic but still below total bloom washout

// ─── Performance ───────────────────────────────────────────
export const POOL_SIZE = 250;
export const MAX_DISTANCE = 2500; // Escape cull distance
export const MAX_DISK_AGE = 1200; // 15s hard cap for disk particles

// ── Schwarzschild radii (in world units, relative to BH_RADIUS) ──
export const RS = 80; // Schwarzschild radius (world units)
export const PHOTON_SPHERE = 1.5 * RS;
export const ISCO_RADIUS = 3.0 * RS;
export const RING3_RADIUS = 4.0 * RS;
export const RING4_RADIUS = 5.0 * RS;
export const RING5_RADIUS = 6.0 * RS;
export const DISK_INNER_EDGE = PHOTON_SPHERE;
export const DISK_OUTER_EDGE = 30.0 * RS;
export const MAX_PARTICLES = 1_000_000;
export const PARTICLE_BYTES = 32;
export const RAY_STEPS = 180;
export const RAY_INCLINATION = 12;

# Realistic Black Hole Visualization — Design Spec

## Overview

Overhaul Event Horizon's black hole rendering and simulation to produce a physically grounded, visually epic black hole visualization. Replace the current sprite-based billboard rings and CPU-side physics with a ray-traced black hole renderer, GPU-driven particle simulation, and physics-derived accretion ring system.

The guiding principle: **the black hole is completely invisible until matter arrives.** No rings, no glow, no photon sphere — just black space. Everything the user sees is an emergent property of the matter they create.

## Goals

- Physically accurate black hole rendering via Schwarzschild geodesic ray-tracing
- Dynamic accretion rings that only glow when fed by disrupted matter
- Planet tidal disruption with visible shrinking, surface dissolution, and mass-particle emission
- Star light-drain effect with luminous streamers and rapid ring cascades
- Per-session randomized color theme
- 100K–500K GPU-driven particles at 60fps, with architecture ready for future optimization toward millions
- Billboard-style black hole that always presents its most cinematic angle

## Non-Goals

- Kerr (rotating) black hole metric — Schwarzschild only for v1
- Physically accurate stellar spectral classification
- Mobile / low-end GPU support (targeting decent desktop GPUs)
- Sound design
- UI/HUD beyond the existing click-to-spawn interaction

---

## Architecture

### Two-Layer Rendering Pipeline

The renderer splits into two composited layers:

**Layer 1 — Ray-traced black hole (fullscreen fragment shader)**

A fullscreen quad with a custom fragment shader traces Schwarzschild geodesics per pixel. This layer renders:

- **Black hole shadow**: Rays that fall below `r = r_s` render as pure black
- **Gravitational lensing**: Background starfield is sampled at the deflected ray direction after geodesic integration, producing natural Einstein ring distortion
- **Accretion disk**: An infinitely thin equatorial disk sampled at ray–plane crossings, colored/brightened by the radial intensity texture
- **Photon ring**: Emerges naturally from the geodesic math at `r ≈ 1.5 r_s` — only visible when there is light to bend

The ray-tracer uses the **Schwarzschild geodesic equation** in Cartesian form (the "Newtonian force trick" from Starless):

```
h² = |r × v|²                    (conserved angular momentum)
a = -1.5 · h² · r / |r|⁵        (geodesic acceleration)
```

Integrated via **leapfrog (symplectic) integration** at 100–150 steps per pixel. Adaptive step sizing: coarser far from the BH, finer near it.

**Fixed viewing inclination**: The ray-tracer always renders from ~15–20° off the equatorial plane (billboard style). The camera's orbit controls rotate the Three.js scene around the BH, but the BH itself always faces the viewer. This guarantees the rings always look full and dramatic regardless of camera angle.

**Resolution**: The ray-trace pass runs at **half native resolution** and is upscaled bilinearly. On a 1920×1080 display this means 960×540 ray-trace pixels — a 4× reduction in geodesic work with minimal visual impact since the disk and lensing are smooth, low-frequency effects. High-DPI displays benefit even more.

**Caching optimization**: The ray-traced pass only re-renders when the radial intensity texture changes. A simple **dirty flag** is set whenever the simulation writes to the radial texture (particle accretion or star cascade); cleared after the ray-trace pass runs. When no matter is being disrupted, the cached frame is reused.

**Layer 2 — Three.js scene (standard rendering)**

Planets, stars, GPU particles, star streamers, and the background starfield are rendered as Three.js objects. A **post-process lensing warp shader** distorts scene objects near the BH to match the ray-traced gravitational lensing.

### Post-Processing Chain

1. Ray-trace pass (fullscreen quad)
2. Three.js scene render
3. Composite layers
4. Post-process lensing warp on scene objects
5. UnrealBloomPass (soft glow)
6. ACESFilmic tone mapping

### Data Flow: Simulation → Ray-Tracer

The bridge between the particle simulation and the ray-traced disk is a **radial intensity texture** — a 1D texture (256–512 texels) spanning from the event horizon to the outer disk edge. Each texel stores the heat/density at that radius. Implementation varies by backend:
- **WebGPU path**: A storage buffer written by the compute pass, then copied to a WebGL texture for the ray-tracer
- **WebGL2 fallback**: A 1D framebuffer (1×512 render target) that particles are rasterized into as points with additive blending

Each frame:
1. GPU particle simulation runs (compute pass)
2. Particles at the disk plane write their heat contribution to a radial framebuffer (rasterize particles as points into a 1D render target, blending additively)
3. Star light-drain effect writes its cascade intensity directly to the same texture
4. The radial intensity texture is passed as a uniform to the ray-tracer's disk shader
5. Ray-tracer samples it during equatorial plane crossings

---

## Accretion Ring System

### Ring Radii

Five rings at fixed Schwarzschild-derived radii (in units of Schwarzschild radius `r_s`):

| Ring | Radius | Physics Basis | Role |
|------|--------|--------------|------|
| 1 | 1.5 r_s | Photon sphere | Brief flash before event horizon |
| 2 | 3.0 r_s | ISCO (innermost stable circular orbit) | Peak brightness, matter's last stable orbit |
| 3 | ~4.0 r_s | Unstable transition zone | Hot intermediate |
| 4 | ~5.0 r_s | Mid accretion zone | Warming |
| 5 | ~6.0 r_s | Outer feeding zone | First to light up |

These radii define the visual structure of the disk shader — brightness peaks at these radii when the intensity texture has energy there, with smooth falloff between them.

### Cascade Behavior

- Matter enters the system → Ring 5 (outermost) glows first
- Spirals inward → each ring lights in sequence (outside-in)
- Ring 2 (ISCO) = brightest, matter piles up at last stable orbit
- Ring 1 (photon sphere) = brief flash of lensed light, then gone past event horizon
- All rings fade back to fully dark when no matter is feeding them

### Initial State

When no matter is present: all ring intensities = 0, disk shader outputs nothing, photon ring is invisible (no light to bend), BH shadow is black against black space. The background starfield still gets lensed (subtle "something is there" distortion), but the BH itself is completely invisible.

---

## Per-Session Color Theme

### Generation

On each page load, a `ThemeGenerator` creates a random color theme:

1. Pick a random base hue (0–360°)
2. Derive a gradient of 5–8 color stops from darkest (outer rings) to brightest (inner rings / white-hot)
3. Add a subtle secondary hue shift across the gradient for richness (e.g., a blue theme shifts toward purple in the inner rings)

### Application

- **Ring gradient**: Outer rings use the deepest theme shade, inner rings brighten toward white through the theme hue
- **Particles**: Colored in the theme palette, brightness modulated by heat/velocity
- **Star streamers**: Brightest variant of the theme
- **Planets/stars**: Individual random colors biased toward complementary range so they contrast against the rings they feed
- **All shaders** receive the theme as uniforms (a small color ramp texture or 5–8 vec3 uniforms)

### Examples

- Deep amber/gold → white-hot inner rings
- Cool blue → cyan-white inner glow
- Violet/magenta → pink-white core
- Emerald → yellow-white heating

---

## Planet Disruption System

### Tidal Stripping Mechanics

- **Roche limit threshold**: Distance-based trigger, scaled by planet radius
- **Stripping rate**: Inverse-square ramp with distance — gentle at the threshold, explosive near ISCO. The rate function: `rate = k / (d - r_event)²` clamped to a maximum
- **Mass–radius coupling**: Planet radius shrinks proportional to mass lost. Mass scales as r³, so losing 10% mass ≈ 3.4% radius decrease

### Particle Emission

- Particles spawn from **random points on the planet's current mesh surface** — uniform distribution
- Initial velocity: planet's orbital velocity + small random ejection impulse (direction: surface normal + random perturbation)
- Particles always originate visually from the planet mesh, never from empty space

### Geodesic Template Paths

**Key optimization**: Instead of integrating geodesics per-particle, pre-compute a library of ~50–100 geodesic trajectories at various impact parameters and starting distances.

Each particle:
1. Selects the nearest template path based on its spawn position/velocity
2. Adds stochastic jitter: lateral offset, phase variation, speed perturbation
3. Follows the jittered template path toward the disk plane

This gives millions of visually distinct trajectories from dozens of actual geodesic computations.

### Volumetric Dissolution Shader

The planet's fragment shader implements a noise-based discard effect:

- `disruptionProgress` uniform ranges from 0.0 (intact) to 1.0 (fully dissolved)
- A 3D noise function (simplex or Perlin) is evaluated at each fragment's object-space position
- Fragments where `noise(pos) < disruptionProgress` are discarded
- Combined with shrinking radius: solid sphere → porous/crumbling → tiny remnant → gone
- Particles emit only from points that are still "solid" (not discarded), ensuring they visually detach from the remaining surface

### Particle Lifecycle

1. **Ejected**: Leaves planet surface, visible as a lit point in the theme color
2. **Spiraling**: Follows geodesic template toward disk plane, part of visible particle streams
3. **Accreted**: Reaches a ring radius, heat/density written to radial intensity texture, particle visual fades
4. **Consumed**: Crosses event horizon radius, removed from simulation and recycled

### Budget

- Initial target: 100K–500K total active particles
- Peak emission: ~200–1000 particles per disruption event per frame, scaling with planet size
- Particle state: position (vec3), velocity (vec3), age, heat — 32 bytes per particle in GPU buffer

---

## Star Light-Drain Effect

### Trigger

Stars have a larger capture threshold than planets (they're bigger and more loosely bound gravitationally). When a star crosses this threshold, the light-drain begins.

### Luminous Streamer

- A ribbon mesh arcs from the star toward the BH, following a pre-computed geodesic template path
- Rendered similarly to the existing `StarStream.ts` — dynamic geometry, two vertices per segment for ribbon width
- Color: brightest variant of the session theme, additive blending for intense glow
- Width: tapers from thick at the star to thin near the BH
- Animated flow: scrolling brightness ripple along the ribbon conveys motion/speed

### Ring Cascade

- As the streamer reaches each ring radius, that ring's intensity spikes in the radial intensity texture
- Cascade speed is fast — approximately 0.5–1.0 seconds from outer ring to inner ring (light moves fast)
- Sequence: Ring 5 → 4 → 3 → 2 → 1, each briefly flaring then dimming as the wavefront passes
- At Ring 1 (photon sphere): brief bright flash, then fades past event horizon

### Star Visual Response

- Star dims and shrinks as luminosity drains — shader reduces brightness and radius
- Plasma surface animation (existing simplex noise) slows as the star "dies"
- Once fully drained: star disappears or collapses to a tiny dim remnant that gets swallowed

### Performance

No particles involved. The entire effect is shader-driven:
- One ribbon mesh for the streamer (same cost as existing StarStream)
- Direct writes to the radial intensity texture for the cascade
- Star's own shader handles dimming via uniforms

Maximum 4 stars active simultaneously, each with one active streamer.

---

## GPU Particle System

### Architecture: WebGPU Compute Shaders

**Three.js integration strategy**: The current project uses `THREE.WebGLRenderer`. WebGPU compute will run on a **separate WebGPU device** alongside the WebGL context — the compute shaders write particle state to GPU buffers, which are read back into a shared `Float32Array` and uploaded to Three.js `BufferGeometry` attributes each frame. This avoids migrating the entire rendering pipeline to Three.js's experimental `WebGPURenderer` while still getting GPU-accelerated particle physics. The CPU-side readback is a single `mapAsync` call per frame (~0.1ms for 500K particles) — negligible compared to the compute savings.

If `WebGPURenderer` stabilizes in Three.js during development, the architecture can migrate to fully shared buffers with no readback, but this is not a dependency.

Particles live entirely on the GPU in storage buffers. The simulation loop per frame:

1. **Compute pass — Physics** (WebGPU): Each particle's position/velocity is updated. Particles follow their assigned geodesic template path with per-particle jitter applied. Handles collision detection with the disk plane (for accretion) and event horizon (for removal).

2. **Compute pass — Radial write** (WebGPU): Particles at the disk plane atomically add their heat contribution to a 1D radial buffer (the radial intensity texture source).

3. **Readback + upload**: Map the particle position/color buffer, copy to Three.js `BufferGeometry` attributes.

4. **Render pass** (Three.js WebGL): Particles rendered as point sprites from the BufferGeometry. Size/color driven by age and heat.

### Buffer Layout

Per-particle state (32 bytes):
- `position`: vec3 (12 bytes)
- `velocity`: vec3 (12 bytes)
- `age`: f32 (4 bytes)
- `heat`: f32 (4 bytes)

At 500K particles: ~16MB GPU memory. At 100K: ~3.2MB.

### Particle Pool

Fixed-size buffer allocated at startup (500K slots). New particles are written to the next free slot. When a particle is consumed (crosses event horizon), its slot is marked free via an atomic free-list on the GPU.

### WebGL2 Fallback

If WebGPU is unavailable, fall back to **transform feedback** ping-pong:
- Two position/velocity buffers, swapped each frame
- Vertex shader runs the physics, writes to transform feedback buffer
- Radial write done via a separate render pass (rasterize particles as points into a 1D framebuffer)
- Same visual result, slightly less efficient

### Future Optimization Path

To scale toward millions of particles:
- **LOD**: Particles far from camera merge into larger, fewer representatives
- **Early cull**: Particles past the event horizon are immediately recycled
- **Spatial hashing**: For inter-particle effects if ever needed
- **Reduced state**: Drop velocity for accreted particles (they're on fixed circular orbits), halving their memory
- **Template path quantization**: Snap particles to discrete template bins, enabling batch processing

---

## Camera System

### Billboard Black Hole

The ray-traced black hole always renders from a fixed inclination (~15–20° off equatorial). OrbitControls rotate the Three.js scene (planets, stars, particles) around the BH, but the BH's visual presentation is constant.

User controls:
- **Right-click drag / middle-click**: Orbit (rotates the scene around the BH)
- **Scroll**: Zoom (min/max distance constrained)
- **Left-click**: Spawn planet (existing behavior)
- **Left-click hold**: Grow planet → star conversion at threshold
- **No panning**: Camera always targets the origin

### Compositing

The fixed-inclination ray-trace and the orbiting scene must be composited so that:
- Scene objects pass behind the BH shadow (occluded correctly)
- Scene objects near the BH are warped by the post-process lensing shader
- The disk glow from the ray-tracer blends additively with nearby scene particles

---

## Interaction Model

Mostly unchanged from current implementation, with one adjustment:

- **Click**: Spawn planet at click position (raycasted to XZ plane, minimum distance from BH)
- **Click + hold**: Planet grows. At radius threshold (~14 units), converts to star
- **Star cap**: Maximum 4 stars simultaneously (increased from current cap of 2, to support richer multi-object scenes)
- **Planet cap**: No hard cap — user can spawn freely (GPU particle budget is the practical limit)
- **Release**: Body gets orbital velocity injection, begins orbiting

---

## File Structure (Proposed Changes)

```
src/
  renderer/
    RayTracer.ts              — NEW: fullscreen quad, geodesic fragment shader
    shaders/
      geodesicShader.ts       — NEW: Schwarzschild ray-tracing shader
      diskSampleShader.ts     — NEW: disk color/brightness from radial texture
      lensingWarpShader.ts    — REPLACE: upgraded post-process lensing
      planetShader.ts         — MODIFY: add noise-based dissolution
      starShader.ts           — MODIFY: add dimming/dying behavior
      particleShader.ts       — MODIFY: adapt for GPU buffer input
      streamShader.ts         — MODIFY: update for light-drain streamer visuals
    AccretionDisk.ts          — REMOVE: replaced by ray-traced disk (diskShader.ts also removed)
    BlackHole.ts              — REMOVE: replaced by ray-tracer
    StarStream.ts             — MODIFY: adapt for star light-drain streamer
    Starfield.ts              — KEEP: background starfield remains as Three.js points; ray-tracer lenses it via the post-process warp
    Bodies.ts                 — MODIFY: support dissolution uniforms
    Particles.ts              — REWRITE: GPU compute particle system
    SceneManager.ts           — MODIFY: two-layer compositing pipeline
  simulation/
    Simulation.ts             — MODIFY: remove CPU particle physics, keep body orbits
    disruption.ts             — MODIFY: emit to GPU particle buffer instead of CPU pool
    gravity.ts                — KEEP: still needed for planet/star orbital mechanics
    Body.ts                   — MODIFY: add disruptionProgress, luminosityDrain fields
    Pool.ts                   — MODIFY: remove particle/fragment/disk pooling, keep planet/star body allocation
    GeodesicTemplates.ts      — NEW: pre-computed geodesic path library
  theme/
    ThemeGenerator.ts         — NEW: per-session random color theme
  input/
    InputHandler.ts           — MODIFY: update star cap (4), use theme colors
    demo.ts                   — MODIFY: update spawn calls for new theme/color API
  constants.ts                — MODIFY: new physics constants, remove old color arrays
  main.ts                     — MODIFY: init ray-tracer, theme, GPU particles
```

---

## Key Risks and Mitigations

| Risk | Mitigation |
|------|-----------|
| WebGPU not available in user's browser | WebGL2 transform feedback fallback path |
| Ray-tracer too slow at high step counts | Adaptive stepping, caching when disk is static, quality presets |
| Radial intensity texture banding | Use 512 texels with smooth interpolation, apply temporal smoothing |
| Planet dissolution + shrinking looks janky | Tune noise frequency/octaves, ensure particles emit from solid regions only |
| Star light-drain cascade too fast to see | Tunable cascade speed, slight per-ring hold time before fade |
| Compositing artifacts between ray-trace and scene layers | Depth-aware compositing, matched lensing parameters between layers |

---

## Success Criteria

1. Black hole is completely invisible with no matter present — indistinguishable from empty space
2. Spawning a planet and watching it get disrupted produces a visible cascade through the accretion rings
3. Stars produce a dramatic light-drain streamer with rapid ring cascade
4. Gravitational lensing visibly distorts the background starfield near the BH
5. Each page load produces a visually distinct color theme
6. 60fps sustained with ~100K active particles on a mid-range desktop GPU
7. The black hole looks equally impressive from any camera orbit angle

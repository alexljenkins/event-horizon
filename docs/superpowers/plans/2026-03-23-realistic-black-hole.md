# Realistic Black Hole Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the sprite-based black hole with a ray-traced Schwarzschild renderer, GPU-driven particles, and physics-derived accretion rings — all invisible until matter arrives.

**Architecture:** Two-layer rendering: a fullscreen geodesic ray-tracer for the BH/disk/lensing composited beneath a Three.js scene layer (planets, stars, particles). A 1D radial intensity texture bridges the simulation (which writes particle heat at each radius) to the ray-tracer (which samples it for disk brightness). Billboard-style fixed inclination — the BH always faces the camera.

**Tech Stack:** Three.js 0.183, TypeScript, WebGPU compute shaders (WebGL2 transform feedback fallback), custom GLSL fragment shaders, Vite.

**Spec:** `docs/superpowers/specs/2026-03-23-realistic-black-hole-design.md`

---

## File Structure

```
src/
  main.ts                              — MODIFY: init theme, ray-tracer, GPU particles; update game loop
  constants.ts                         — MODIFY: add Schwarzschild constants, remove old color arrays

  theme/
    ThemeGenerator.ts                  — NEW: random hue → 8-stop color ramp + uniforms

  renderer/
    RayTracer.ts                       — NEW: fullscreen quad, manages geodesic shader + radial texture
    RadialIntensityTexture.ts          — NEW: 1×512 render target, write API, dirty flag
    shaders/
      geodesicShader.ts                — NEW: Schwarzschild ray-tracing + disk sampling
      lensingWarpShader.ts             — NEW: replaces lensingShader.ts, post-process warp for scene objects
      planetShader.ts                  — MODIFY: add noise-based dissolution (discard)
      starShader.ts                    — MODIFY: add luminosity drain + dying behavior
      particleShader.ts                — MODIFY: read from GPU buffer attributes
      streamShader.ts                  — MODIFY: update for light-drain streamer visuals
    AccretionDisk.ts                   — REMOVE (Task 15)
    BlackHole.ts                       — REMOVE (Task 15)
    shaders/diskShader.ts              — REMOVE (Task 15)
    shaders/lensingShader.ts           — REMOVE (Task 15)
    StarStream.ts                      — MODIFY: adapt for star light-drain streamer
    Starfield.ts                       — KEEP
    Bodies.ts                          — MODIFY: pass dissolution uniforms
    Particles.ts                       — REWRITE: GPU compute particle system
    SceneManager.ts                    — MODIFY: two-layer compositing pipeline

  simulation/
    Simulation.ts                      — MODIFY: remove CPU particle physics, wire GPU particles
    disruption.ts                      — MODIFY: emit to GPU particle buffer
    gravity.ts                         — KEEP
    Body.ts                            — MODIFY: add luminosityDrain field
    Pool.ts                            — MODIFY: remove fragment/disk pooling
    GeodesicTemplates.ts               — NEW: pre-computed geodesic path library

  input/
    InputHandler.ts                    — MODIFY: star cap 4, use theme colors

  simulation/
    demo.ts                            — MODIFY: use theme colors
```

---

## Phase 1: Foundation

### Task 1: Theme Generator

**Files:**
- Create: `src/theme/ThemeGenerator.ts`
- Modify: `src/constants.ts` (remove PLANET_COLORS, STAR_COLORS)

- [ ] **Step 1: Create ThemeGenerator with color ramp generation**

Create `src/theme/ThemeGenerator.ts`:

```typescript
import { Color } from 'three';

export interface Theme {
  /** Base hue 0-360 */
  baseHue: number;
  /** 8 color stops: index 0 = outermost/darkest, index 7 = innermost/white-hot */
  ramp: Color[];
  /** Complementary hue for planets/stars (contrasts with rings) */
  complementaryHue: number;
}

/**
 * Generates a random color theme for the session.
 * The ramp goes from deep dark outer-ring color to white-hot inner-ring color.
 */
export function generateTheme(seed?: number): Theme {
  const baseHue = seed !== undefined ? seed : Math.random() * 360;
  // Secondary hue shifts slightly for inner rings (e.g. blue → purple)
  const innerHueShift = 30;
  const complementaryHue = (baseHue + 180) % 360;

  const ramp: Color[] = [];
  for (let i = 0; i < 8; i++) {
    const t = i / 7; // 0 (outer) to 1 (inner)
    const hue = (baseHue + innerHueShift * t) % 360;
    // Saturation: high at outer, drops toward white at inner
    const saturation = 1.0 - t * 0.7;
    // Lightness: very dark at outer, white-hot at inner
    const lightness = 0.05 + t * 0.9;
    const c = new Color();
    c.setHSL(hue / 360, saturation, lightness);
    ramp.push(c);
  }

  return { baseHue, ramp, complementaryHue };
}

/**
 * Returns a random planet color that contrasts with the theme's ring colors.
 */
export function randomPlanetColor(theme: Theme): Color {
  const hue = (theme.complementaryHue + (Math.random() - 0.5) * 60) % 360;
  return new Color().setHSL(hue / 360, 0.3, 0.15);
}

/**
 * Returns a random star color biased toward the theme's warm/bright range.
 */
export function randomStarColor(theme: Theme): Color {
  const hue = (theme.baseHue + (Math.random() - 0.5) * 40) % 360;
  return new Color().setHSL(hue / 360, 0.3, 0.85 + Math.random() * 0.15);
}
```

- [ ] **Step 2: Update constants.ts — remove old color arrays, add Schwarzschild constants**

In `src/constants.ts`, remove `PLANET_COLORS` and `STAR_COLORS` arrays (lines 56-71). Add:

```typescript
// ── Schwarzschild radii (in world units, relative to BH_RADIUS) ──
export const RS = 30;                          // Schwarzschild radius (world units)
export const PHOTON_SPHERE = 1.5 * RS;         // 45 — photon sphere
export const ISCO_RADIUS = 3.0 * RS;           // 90 — innermost stable circular orbit
export const RING3_RADIUS = 4.0 * RS;          // 120 — unstable transition
export const RING4_RADIUS = 5.0 * RS;          // 150 — mid accretion
export const RING5_RADIUS = 6.0 * RS;          // 180 — outer feeding zone
export const DISK_INNER_EDGE = PHOTON_SPHERE;  // inner edge of ray-traced disk
export const DISK_OUTER_EDGE = RING5_RADIUS * 1.5; // 270 — outer edge with margin

// ── Stars ──
export const MAX_ACTIVE_STARS = 4;             // increased from 2

// ── GPU Particles ──
export const MAX_PARTICLES = 500_000;
export const PARTICLE_BYTES = 32;              // vec3 pos + vec3 vel + age + heat

// ── Ray-tracer ──
export const RAY_STEPS = 120;                  // geodesic integration steps per pixel
export const RAY_INCLINATION = 15;             // degrees off equatorial plane
```

- [ ] **Step 3: Verify the app still compiles**

Run: `npx tsc --noEmit`

Any imports of `PLANET_COLORS` or `STAR_COLORS` will break — fix them in the next steps. Note all files that need updating.

- [ ] **Step 4: Update InputHandler.ts to use theme colors**

In `src/input/InputHandler.ts`:
- Import `generateTheme, randomPlanetColor, randomStarColor, Theme` from `../theme/ThemeGenerator`
- Accept `theme: Theme` in the constructor
- Replace `PLANET_COLORS[Math.floor(Math.random() * PLANET_COLORS.length)]` with `randomPlanetColor(theme).getHex()`
- Replace `STAR_COLORS[Math.floor(Math.random() * STAR_COLORS.length)]` with `randomStarColor(theme).getHex()`
- Update `MAX_ACTIVE_STARS` import to use new constant value (4)
- Remove hardcoded star color lerp targets (blue giant, yellow, red dwarf) — instead use theme ramp bright end

- [ ] **Step 5: Update demo.ts to use theme colors**

In `src/simulation/demo.ts`:
- Accept `theme: Theme` parameter in `setupDemo()`
- Replace hardcoded planet/star hex colors with `randomPlanetColor(theme).getHex()` / `randomStarColor(theme).getHex()`

- [ ] **Step 6: Update main.ts to generate theme at startup**

In `src/main.ts`:
- Import `generateTheme` from `./theme/ThemeGenerator`
- At the top of init: `const theme = generateTheme();`
- Pass `theme` to `InputHandler` constructor and `setupDemo()`

- [ ] **Step 7: Verify compilation and run dev server**

Run: `npx tsc --noEmit && npx vite dev`

Expected: App compiles, runs, planets/stars spawn with theme-derived colors. Visual change: planet and star colors will be different from before (complementary hue system instead of fixed palette).

- [ ] **Step 8: Commit**

```bash
git add src/theme/ src/constants.ts src/input/InputHandler.ts src/simulation/demo.ts src/main.ts
git commit -m "feat: add per-session color theme generator, replace fixed palettes"
```

---

### Task 2: Body.ts — Add luminosityDrain field

**Files:**
- Modify: `src/simulation/Body.ts`

- [ ] **Step 1: Add luminosityDrain to CelestialBody interface**

In `src/simulation/Body.ts`, add to the `CelestialBody` interface:

```typescript
/** 0–1 progress of star light being drained into BH. 0 = full brightness, 1 = dead. */
luminosityDrain: number;
```

- [ ] **Step 2: Initialize in createBody and resetBody**

In `createBody()`, add: `luminosityDrain: 0`
In `resetBody()`, add: `body.luminosityDrain = 0;`

- [ ] **Step 3: Verify compilation**

Run: `npx tsc --noEmit`
Expected: PASS — luminosityDrain is initialized everywhere.

- [ ] **Step 4: Commit**

```bash
git add src/simulation/Body.ts
git commit -m "feat: add luminosityDrain field to CelestialBody"
```

---

## Phase 2: Ray-Traced Black Hole

### Task 3: Geodesic Ray-Tracing Shader

**Files:**
- Create: `src/renderer/shaders/geodesicShader.ts`

This is the core mathematical shader. It traces Schwarzschild geodesics per pixel using the Cartesian "Newtonian force trick" with leapfrog integration.

- [ ] **Step 1: Create the geodesic shader**

Create `src/renderer/shaders/geodesicShader.ts`:

```typescript
export const GeodesicShader = {
  uniforms: {
    uResolution: { value: null },       // vec2 — render target size
    uCameraPos: { value: null },        // vec3 — ray-tracer camera position (fixed inclination)
    uCameraDir: { value: null },        // vec3 — camera forward
    uCameraUp: { value: null },         // vec3 — camera up
    uCameraRight: { value: null },      // vec3 — camera right
    uFov: { value: 1.0 },              // float — field of view factor
    uRS: { value: 1.0 },               // float — Schwarzschild radius (normalized to 1)
    uSteps: { value: 120 },            // int — integration steps
    uDiskInner: { value: 1.5 },        // float — inner disk edge (photon sphere, in rs units)
    uDiskOuter: { value: 9.0 },        // float — outer disk edge (in rs units)
    uRadialTex: { value: null },       // sampler2D — 1×512 radial intensity
    uRamp0: { value: null },           // vec3 — theme color ramp stops
    uRamp1: { value: null },
    uRamp2: { value: null },
    uRamp3: { value: null },
    uRamp4: { value: null },
    uRamp5: { value: null },
    uRamp6: { value: null },
    uRamp7: { value: null },
    uBackgroundTex: { value: null },   // samplerCube or sampler2D — starfield background
    uHasBackground: { value: false },  // bool — whether background texture is loaded
  },

  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = vec4(position.xy, 0.0, 1.0);
    }
  `,

  fragmentShader: /* glsl */ `
    precision highp float;

    uniform vec2 uResolution;
    uniform vec3 uCameraPos;
    uniform vec3 uCameraDir;
    uniform vec3 uCameraUp;
    uniform vec3 uCameraRight;
    uniform float uFov;
    uniform float uRS;
    uniform int uSteps;
    uniform float uDiskInner;
    uniform float uDiskOuter;
    uniform sampler2D uRadialTex;

    uniform vec3 uRamp0, uRamp1, uRamp2, uRamp3;
    uniform vec3 uRamp4, uRamp5, uRamp6, uRamp7;
    uniform bool uHasBackground;

    varying vec2 vUv;

    // ── Disk color from radial texture + theme ramp ──
    vec3 sampleDisk(float r) {
      // Map radius to 0-1 UV for radial texture
      float u = clamp((r - uDiskInner) / (uDiskOuter - uDiskInner), 0.0, 1.0);
      float intensity = texture2D(uRadialTex, vec2(u, 0.5)).r;

      if (intensity < 0.001) return vec3(0.0);

      // Map radius to theme ramp index (0=outer, 7=inner)
      float rampT = 1.0 - u; // invert: inner disk = high ramp index
      float rampIdx = rampT * 7.0;
      int idx = int(floor(rampIdx));
      float frac = fract(rampIdx);

      // Sample two adjacent ramp colors and interpolate
      vec3 colors[8];
      colors[0] = uRamp0; colors[1] = uRamp1; colors[2] = uRamp2; colors[3] = uRamp3;
      colors[4] = uRamp4; colors[5] = uRamp5; colors[6] = uRamp6; colors[7] = uRamp7;

      vec3 c0 = colors[min(idx, 7)];
      vec3 c1 = colors[min(idx + 1, 7)];
      vec3 diskColor = mix(c0, c1, frac);

      return diskColor * intensity;
    }

    void main() {
      // ── Ray generation ──
      vec2 ndc = (vUv - 0.5) * 2.0;
      ndc.x *= uResolution.x / uResolution.y; // aspect ratio correction

      vec3 rayDir = normalize(uCameraDir + ndc.x * uCameraRight * uFov + ndc.y * uCameraUp * uFov);
      vec3 pos = uCameraPos;
      vec3 vel = rayDir;

      // ── Conserved angular momentum ──
      vec3 h = cross(pos, vel);
      float h2 = dot(h, h);

      // ── Adaptive step size: coarser far, finer near BH ──
      float totalDist = length(pos);
      float stepBase = max(totalDist * 0.02, 0.05);

      // ── Accumulated disk color ──
      vec3 diskAccum = vec3(0.0);
      float diskAlpha = 0.0;

      // ── Leapfrog geodesic integration ──
      for (int i = 0; i < 200; i++) {
        if (i >= uSteps) break;

        float r = length(pos);

        // Adaptive step: smaller near BH
        float step = stepBase * (1.0 + log(max(r, 1.0)));
        step = min(step, 2.0);

        vec3 oldPos = pos;

        // Leapfrog: position half-step
        pos += vel * step;

        // Geodesic acceleration (Schwarzschild "Newtonian force trick")
        float r2 = dot(pos, pos);
        float r5 = r2 * r2 * sqrt(r2);
        vec3 accel = -1.5 * h2 * pos / max(r5, 0.001);

        // Leapfrog: velocity full-step
        vel += accel * step;

        float newR = length(pos);

        // ── Event horizon check ──
        if (newR < uRS) {
          // Ray fell in — pure black
          gl_FragColor = vec4(diskAccum, diskAlpha);
          return;
        }

        // ── Disk plane crossing check (y = 0 is equatorial plane) ──
        if (oldPos.y * pos.y < 0.0) {
          // Linear interpolation to find exact crossing point
          float t = -oldPos.y / (pos.y - oldPos.y);
          vec3 crossPt = mix(oldPos, pos, t);
          float crossR = length(crossPt);

          if (crossR >= uDiskInner && crossR <= uDiskOuter) {
            vec3 dc = sampleDisk(crossR);
            // Front-to-back compositing
            float a = clamp(length(dc) * 2.0, 0.0, 1.0);
            diskAccum += dc * (1.0 - diskAlpha);
            diskAlpha += a * (1.0 - diskAlpha);
          }
        }

        // ── Escaped check ──
        if (newR > totalDist * 3.0 && i > 10) {
          break;
        }
      }

      // ── Background: sample deflected ray direction ──
      vec3 bg = vec3(0.0);
      // Background starfield would be sampled here if uHasBackground is true
      // For now, pure black background (BH in black space)

      vec3 finalColor = bg * (1.0 - diskAlpha) + diskAccum;
      gl_FragColor = vec4(finalColor, max(diskAlpha, 0.0));
    }
  `,
};
```

- [ ] **Step 2: Verify compilation**

Run: `npx tsc --noEmit`
Expected: PASS — shader is just a string export, no runtime dependencies.

- [ ] **Step 3: Commit**

```bash
git add src/renderer/shaders/geodesicShader.ts
git commit -m "feat: add Schwarzschild geodesic ray-tracing shader"
```

---

### Task 4: Radial Intensity Texture

**Files:**
- Create: `src/renderer/RadialIntensityTexture.ts`

This is the 1×512 data bridge between the simulation and the ray-tracer.

- [ ] **Step 1: Create RadialIntensityTexture**

Create `src/renderer/RadialIntensityTexture.ts`:

```typescript
import {
  DataTexture, FloatType, RedFormat, LinearFilter, ClampToEdgeWrapping
} from 'three';

const TEX_WIDTH = 512;

export class RadialIntensityTexture {
  readonly texture: DataTexture;
  readonly data: Float32Array;
  dirty = false;

  private decayRate: number;

  constructor(decayRate = 0.92) {
    this.data = new Float32Array(TEX_WIDTH);
    this.texture = new DataTexture(this.data, TEX_WIDTH, 1, RedFormat, FloatType);
    this.texture.minFilter = LinearFilter;
    this.texture.magFilter = LinearFilter;
    this.texture.wrapS = ClampToEdgeWrapping;
    this.texture.needsUpdate = true;
    this.decayRate = decayRate;
  }

  /**
   * Write heat at a normalized radius (0 = inner edge, 1 = outer edge).
   * Additively blends with existing value.
   */
  addHeat(normalizedRadius: number, amount: number): void {
    const idx = Math.floor(Math.max(0, Math.min(1, normalizedRadius)) * (TEX_WIDTH - 1));
    this.data[idx] += amount;
    this.dirty = true;
  }

  /**
   * Write heat at a world-space radius, given inner/outer edges.
   */
  addHeatAtRadius(worldRadius: number, innerEdge: number, outerEdge: number, amount: number): void {
    const norm = (worldRadius - innerEdge) / (outerEdge - innerEdge);
    this.addHeat(norm, amount);
  }

  /**
   * Called once per frame. Applies temporal decay so rings fade when not fed.
   */
  update(): void {
    for (let i = 0; i < TEX_WIDTH; i++) {
      this.data[i] *= this.decayRate;
      if (this.data[i] < 0.001) this.data[i] = 0;
    }
    this.texture.needsUpdate = true;
  }

  /**
   * Returns true if any texel has nonzero intensity.
   */
  hasActivity(): boolean {
    for (let i = 0; i < TEX_WIDTH; i++) {
      if (this.data[i] > 0.001) return true;
    }
    return false;
  }

  /**
   * Reset all intensity to zero.
   */
  clear(): void {
    this.data.fill(0);
    this.dirty = true;
    this.texture.needsUpdate = true;
  }
}
```

- [ ] **Step 2: Verify compilation**

Run: `npx tsc --noEmit`
Expected: PASS

- [ ] **Step 3: Commit**

```bash
git add src/renderer/RadialIntensityTexture.ts
git commit -m "feat: add radial intensity texture for simulation-to-raytracer data bridge"
```

---

### Task 5: RayTracer — Fullscreen Quad

**Files:**
- Create: `src/renderer/RayTracer.ts`

This class manages the fullscreen quad, sets up the geodesic shader uniforms, and renders the ray-traced layer at half resolution.

- [ ] **Step 1: Create RayTracer class**

Create `src/renderer/RayTracer.ts`:

```typescript
import {
  Scene, OrthographicCamera, PlaneGeometry, ShaderMaterial, Mesh,
  WebGLRenderer, WebGLRenderTarget, Vector2, Vector3, LinearFilter,
  HalfFloatType, DoubleSide
} from 'three';
import { GeodesicShader } from './shaders/geodesicShader';
import { RadialIntensityTexture } from './RadialIntensityTexture';
import { Theme } from '../theme/ThemeGenerator';
import {
  RS, DISK_INNER_EDGE, DISK_OUTER_EDGE, RAY_STEPS, RAY_INCLINATION
} from '../constants';

export class RayTracer {
  readonly renderTarget: WebGLRenderTarget;
  readonly radialTexture: RadialIntensityTexture;

  private scene: Scene;
  private camera: OrthographicCamera;
  private material: ShaderMaterial;
  private mesh: Mesh;
  private cachedFrame = false;

  constructor(renderer: WebGLRenderer, theme: Theme) {
    // Half-resolution render target
    const size = renderer.getSize(new Vector2());
    const w = Math.floor(size.x / 2);
    const h = Math.floor(size.y / 2);

    this.renderTarget = new WebGLRenderTarget(w, h, {
      minFilter: LinearFilter,
      magFilter: LinearFilter,
      type: HalfFloatType,
    });

    this.radialTexture = new RadialIntensityTexture();

    // Fullscreen quad scene
    this.scene = new Scene();
    this.camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);

    this.material = new ShaderMaterial({
      uniforms: { ...GeodesicShader.uniforms },
      vertexShader: GeodesicShader.vertexShader,
      fragmentShader: GeodesicShader.fragmentShader,
      depthTest: false,
      depthWrite: false,
      transparent: true,
    });

    // Set fixed camera position (inclined above equatorial plane)
    const inclRad = (RAY_INCLINATION * Math.PI) / 180;
    const camDist = 30; // distance from BH in RS units (normalized space)
    const camPos = new Vector3(0, Math.sin(inclRad) * camDist, Math.cos(inclRad) * camDist);
    const camDir = new Vector3(0, 0, 0).sub(camPos).normalize();
    const camRight = new Vector3().crossVectors(camDir, new Vector3(0, 1, 0)).normalize();
    const camUp = new Vector3().crossVectors(camRight, camDir).normalize();

    this.material.uniforms.uCameraPos.value = camPos;
    this.material.uniforms.uCameraDir.value = camDir;
    this.material.uniforms.uCameraUp.value = camUp;
    this.material.uniforms.uCameraRight.value = camRight;
    this.material.uniforms.uResolution.value = new Vector2(w, h);
    this.material.uniforms.uRS.value = 1.0; // normalized
    this.material.uniforms.uSteps.value = RAY_STEPS;
    this.material.uniforms.uDiskInner.value = DISK_INNER_EDGE / RS; // convert to RS units
    this.material.uniforms.uDiskOuter.value = DISK_OUTER_EDGE / RS;
    this.material.uniforms.uRadialTex.value = this.radialTexture.texture;

    // Set theme ramp colors
    for (let i = 0; i < 8; i++) {
      this.material.uniforms[`uRamp${i}`].value = theme.ramp[i];
    }

    const quad = new PlaneGeometry(2, 2);
    this.mesh = new Mesh(quad, this.material);
    this.scene.add(this.mesh);
  }

  /**
   * Render the ray-traced layer. Skips if radial texture has no changes.
   */
  render(renderer: WebGLRenderer): void {
    this.radialTexture.update();

    // Only re-render if there's activity or the cache is stale
    if (!this.radialTexture.hasActivity() && this.cachedFrame) {
      return;
    }

    renderer.setRenderTarget(this.renderTarget);
    renderer.render(this.scene, this.camera);
    renderer.setRenderTarget(null);
    this.cachedFrame = !this.radialTexture.hasActivity();
  }

  /**
   * Handle window resize — update render target to half new size.
   */
  resize(width: number, height: number): void {
    const w = Math.floor(width / 2);
    const h = Math.floor(height / 2);
    this.renderTarget.setSize(w, h);
    this.material.uniforms.uResolution.value.set(w, h);
    this.cachedFrame = false;
  }
}
```

- [ ] **Step 2: Verify compilation**

Run: `npx tsc --noEmit`
Expected: PASS

- [ ] **Step 3: Commit**

```bash
git add src/renderer/RayTracer.ts
git commit -m "feat: add RayTracer class with fullscreen quad and half-res render target"
```

---

### Task 6: Lensing Warp Shader (Scene Layer)

**Files:**
- Create: `src/renderer/shaders/lensingWarpShader.ts`

This replaces the old `lensingShader.ts`. It warps the Three.js scene objects to match the ray-traced gravitational lensing.

- [ ] **Step 1: Create the lensing warp shader**

Create `src/renderer/shaders/lensingWarpShader.ts`:

```typescript
export const LensingWarpShader = {
  uniforms: {
    tDiffuse: { value: null },        // scene render texture
    tRayTrace: { value: null },       // ray-traced BH layer
    uCenter: { value: null },         // vec2 — BH screen-space center
    uRadius: { value: 0.15 },         // float — BH angular size on screen
    uStrength: { value: 1.5 },        // float — warp strength
  },

  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,

  fragmentShader: /* glsl */ `
    precision highp float;

    uniform sampler2D tDiffuse;
    uniform sampler2D tRayTrace;
    uniform vec2 uCenter;
    uniform float uRadius;
    uniform float uStrength;

    varying vec2 vUv;

    void main() {
      vec2 delta = vUv - uCenter;
      float dist = length(delta);
      vec2 dir = normalize(delta);

      // Gravitational lensing warp for scene objects
      float warpFactor = 0.0;
      if (dist > uRadius * 0.5) {
        // Smooth warp that increases near the BH
        float normDist = dist / uRadius;
        warpFactor = uStrength / (normDist * normDist);
        warpFactor *= smoothstep(uRadius * 0.5, uRadius * 2.0, dist);
      }

      vec2 warpedUv = vUv + dir * warpFactor * 0.01;
      warpedUv = clamp(warpedUv, 0.0, 1.0);

      // Sample scene with warp
      vec4 sceneColor = texture2D(tDiffuse, warpedUv);

      // Sample ray-traced layer (no warp — it's already correct)
      vec4 rayColor = texture2D(tRayTrace, vUv);

      // Composite: ray-traced layer behind scene, BH shadow occludes scene
      // Inside event horizon: only ray-traced layer (black)
      float insideBH = 1.0 - smoothstep(uRadius * 0.4, uRadius * 0.6, dist);

      // Scene objects inside BH are occluded
      sceneColor.rgb *= (1.0 - insideBH);

      // Additive composite for disk glow + scene
      vec3 final = sceneColor.rgb + rayColor.rgb;

      gl_FragColor = vec4(final, 1.0);
    }
  `,
};
```

- [ ] **Step 2: Verify compilation**

Run: `npx tsc --noEmit`
Expected: PASS

- [ ] **Step 3: Commit**

```bash
git add src/renderer/shaders/lensingWarpShader.ts
git commit -m "feat: add lensing warp post-process shader for scene-layer compositing"
```

---

### Task 7: Update SceneManager — Two-Layer Pipeline

**Files:**
- Modify: `src/renderer/SceneManager.ts`

Integrate the ray-tracer into the rendering pipeline. The new flow:
1. Ray-tracer renders BH to its own render target (half-res)
2. Scene renders to its own render target
3. Compositing pass combines them with lensing warp
4. Bloom + tone mapping

- [ ] **Step 1: Read the current SceneManager.ts**

Read `src/renderer/SceneManager.ts` fully. The current pipeline is:
- `EffectComposer` with `RenderPass` → `ShaderPass(LensingShader)` → `UnrealBloomPass`
- `lensingPass` uniform `uCenter` is set by projecting origin to screen coords
- `updateLensing(brightness)` sets `uStrength` and `uBrightness` based on accretion state

- [ ] **Step 2: Modify SceneManager to accept RayTracer and compose layers**

In the `SceneManager` constructor:
1. Import `RayTracer` and `LensingWarpShader` (remove `LensingShader` import)
2. Accept `rayTracer: RayTracer` as constructor parameter, store as `this.rayTracer`
3. Replace the `ShaderPass(LensingShader)` with `ShaderPass(LensingWarpShader)`:

```typescript
// Replace old lensing pass setup:
this.lensingPass = new ShaderPass(LensingWarpShader);
this.lensingPass.uniforms.uCenter.value = new Vector2(0.5, 0.5);
this.lensingPass.uniforms.tRayTrace.value = rayTracer.renderTarget.texture;
```

4. In `render(brightness)`:

```typescript
render(brightness: number): void {
  // 1. Ray-trace the BH layer first
  this.rayTracer.render(this.renderer);

  // 2. Update ray-trace texture reference on the compositing pass
  this.lensingPass.uniforms.tRayTrace.value = this.rayTracer.renderTarget.texture;

  // 3. Project BH origin to screen space for warp center
  const bhScreen = new Vector3(0, 0, 0).project(this.camera);
  this.lensingPass.uniforms.uCenter.value.set(
    (bhScreen.x + 1) / 2,
    (bhScreen.y + 1) / 2
  );

  // 4. Update warp strength
  this.updateLensing(brightness);

  // 5. EffectComposer renders: RenderPass(scene) → LensingWarpShader(composite+warp) → Bloom
  this.composer.render();
}
```

5. In `resize()`:

```typescript
// Add after existing resize logic:
this.rayTracer.resize(width, height);
```

6. Update `updateLensing()`: replace brightness-based strength with activity-based:

```typescript
updateLensing(brightness: number): void {
  const hasActivity = this.rayTracer.radialTexture.hasActivity();
  this.lensingPass.uniforms.uStrength.value = hasActivity ? 1.5 : 0.8;
  // BH angular size on screen depends on camera distance
  const dist = this.camera.position.length();
  this.lensingPass.uniforms.uRadius.value = 30 / dist; // RS / camera distance
}
```

- [ ] **Step 3: Verify compilation and visual test**

Run: `npx tsc --noEmit && npx vite dev`
Expected: App renders with the ray-traced BH layer composited behind the scene. Initially fully black (no matter = invisible BH). Spawning planets should still work — they won't feed the disk yet, but the scene layer should render normally. The starfield should be subtly warped near the BH center.

- [ ] **Step 4: Commit**

```bash
git add src/renderer/SceneManager.ts
git commit -m "feat: integrate two-layer rendering pipeline with ray-tracer compositing"
```

---

## Phase 3: Planet Disruption Overhaul

### Task 8: Planet Dissolution Shader

**Files:**
- Modify: `src/renderer/shaders/planetShader.ts`
- Modify: `src/renderer/Bodies.ts`

- [ ] **Step 1: Read current planetShader.ts and Bodies.ts**

Read both files fully to understand the current instanced rendering setup and per-instance attributes.

- [ ] **Step 2: Add noise-based dissolution to planet shader**

In `src/renderer/shaders/planetShader.ts`, add to the fragment shader:
- A `uniform float uDisruptionProgress` per-instance attribute (or use the existing instanced attribute pipeline in Bodies.ts)
- A 3D simplex noise function (add a noise implementation)
- Discard fragment when `noise(objectSpacePos * noiseFrequency) < disruptionProgress`
- This creates the porous/crumbling look as disruption progresses

Since this uses instanced rendering, the disruption progress needs to be a per-instance attribute. In `Bodies.ts`:
- Add `iDisruption` instanced attribute (Float32BufferAttribute)
- Sync it from `body.disruptionProgress` each frame

- [ ] **Step 3: Verify compilation and visual test**

Run: `npx tsc --noEmit && npx vite dev`
Expected: Planets that approach the BH should start showing noise-based holes in their surface as `disruptionProgress` increases. The existing disruption system already sets this value.

- [ ] **Step 4: Commit**

```bash
git add src/renderer/shaders/planetShader.ts src/renderer/Bodies.ts
git commit -m "feat: add noise-based volumetric dissolution to planet shader"
```

---

### Task 9: Geodesic Template Paths

**Files:**
- Create: `src/simulation/GeodesicTemplates.ts`

Pre-compute a library of ~64 geodesic trajectories at startup. Each template is an array of positions along a photon geodesic from a starting radius/angle toward the BH.

- [ ] **Step 1: Create GeodesicTemplates**

Create `src/simulation/GeodesicTemplates.ts`:

```typescript
import { Vector3 } from 'three';
import { RS } from '../constants';

export interface GeodesicTemplate {
  /** Starting distance from BH (world units) */
  startRadius: number;
  /** Array of positions along the path, sampled at fixed intervals */
  points: Vector3[];
  /** Total path length */
  totalLength: number;
}

const TEMPLATE_STEPS = 200;
const TEMPLATE_DT = 0.5;

/**
 * Integrate a single geodesic path using the Schwarzschild "Newtonian force"
 * in Cartesian coordinates.
 *
 * Starting from (startRadius, 0, 0) with initial velocity directed
 * tangentially with a given inward bias.
 */
function integrateGeodesic(startRadius: number, inwardBias: number): Vector3[] {
  const rs = RS;
  const points: Vector3[] = [];

  // Start position on the x-axis at the given radius
  const pos = new Vector3(startRadius, 0, 0);
  // Initial velocity: mostly tangential (CCW) with some inward component
  const tangent = new Vector3(0, 0, -1).normalize();
  const inward = new Vector3(-1, 0, 0).normalize();
  const speed = Math.sqrt(0.5 * rs / startRadius); // ~Keplerian
  const vel = new Vector3()
    .addScaledVector(tangent, speed * (1 - inwardBias))
    .addScaledVector(inward, speed * inwardBias);

  const h = new Vector3().crossVectors(pos, vel);
  const h2 = h.lengthSq();

  const accel = new Vector3();
  const tempPos = new Vector3();

  for (let i = 0; i < TEMPLATE_STEPS; i++) {
    points.push(pos.clone());

    // Leapfrog integration
    tempPos.copy(pos).addScaledVector(vel, TEMPLATE_DT);

    const r2 = tempPos.lengthSq();
    const r5 = r2 * r2 * Math.sqrt(r2);
    accel.copy(tempPos).multiplyScalar(-1.5 * h2 / Math.max(r5, 0.001));

    vel.addScaledVector(accel, TEMPLATE_DT);
    pos.copy(tempPos);

    // Stop if we hit the event horizon
    if (pos.length() < rs) {
      points.push(pos.clone());
      break;
    }
  }

  return points;
}

/**
 * Pre-compute a library of geodesic templates at various starting radii
 * and inward biases.
 */
export function buildGeodesicTemplates(): GeodesicTemplate[] {
  const templates: GeodesicTemplate[] = [];

  // 8 starting radii × 8 inward biases = 64 templates
  const startRadii = [180, 200, 220, 240, 260, 280, 300, 350];
  const biases = [0.1, 0.15, 0.2, 0.25, 0.3, 0.35, 0.4, 0.5];

  for (const r of startRadii) {
    for (const b of biases) {
      const points = integrateGeodesic(r, b);
      let totalLength = 0;
      for (let i = 1; i < points.length; i++) {
        totalLength += points[i].distanceTo(points[i - 1]);
      }
      templates.push({ startRadius: r, points, totalLength });
    }
  }

  return templates;
}

/**
 * Find the best-matching template for a particle at a given position
 * with a given velocity direction.
 */
export function findNearestTemplate(
  templates: GeodesicTemplate[],
  radius: number,
): GeodesicTemplate {
  let best = templates[0];
  let bestDist = Infinity;

  for (const t of templates) {
    const d = Math.abs(t.startRadius - radius);
    if (d < bestDist) {
      bestDist = d;
      best = t;
    }
  }

  return best;
}
```

- [ ] **Step 2: Verify compilation**

Run: `npx tsc --noEmit`
Expected: PASS

- [ ] **Step 3: Commit**

```bash
git add src/simulation/GeodesicTemplates.ts
git commit -m "feat: add pre-computed geodesic template path library"
```

---

### Task 10: Particle System — CPU Path (Fully Functional)

**Files:**
- Rewrite: `src/renderer/Particles.ts`

Build the complete CPU particle system first. This will be the functional core AND the WebGL2 fallback. WebGPU compute is added as Task 10b on top.

- [ ] **Step 1: Read current Particles.ts**

Read `src/renderer/Particles.ts` fully to understand the existing API and how it's called from `main.ts`.

- [ ] **Step 2: Rewrite Particles.ts with CPU particle simulation**

Rewrite `src/renderer/Particles.ts`:

```typescript
import {
  Points, BufferGeometry, Float32BufferAttribute, ShaderMaterial,
  AdditiveBlending, Vector3, Color, Scene
} from 'three';
import { ParticleShader } from './shaders/particleShader';
import { RadialIntensityTexture } from './RadialIntensityTexture';
import { GeodesicTemplate, findNearestTemplate } from '../simulation/GeodesicTemplates';
import { MAX_PARTICLES, RS, DISK_INNER_EDGE, DISK_OUTER_EDGE } from '../constants';
import type { Theme } from '../theme/ThemeGenerator';

export class Particles {
  readonly points: Points;

  private positions: Float32Array;
  private velocities: Float32Array;
  private ages: Float32Array;
  private heats: Float32Array;
  private active: Uint8Array;
  private templateIndices: Uint32Array;
  private templateProgress: Float32Array;
  private jitterOffsets: Float32Array;

  // Rendering attributes
  private colors: Float32Array;
  private sizes: Float32Array;
  private alphas: Float32Array;

  private freeList: number[];
  private activeCount = 0;
  private templates: GeodesicTemplate[];
  private theme: Theme;

  constructor(templates: GeodesicTemplate[], theme: Theme, scene: Scene) {
    this.templates = templates;
    this.theme = theme;

    // Simulation state
    this.positions = new Float32Array(MAX_PARTICLES * 3);
    this.velocities = new Float32Array(MAX_PARTICLES * 3);
    this.ages = new Float32Array(MAX_PARTICLES);
    this.heats = new Float32Array(MAX_PARTICLES);
    this.active = new Uint8Array(MAX_PARTICLES);
    this.templateIndices = new Uint32Array(MAX_PARTICLES);
    this.templateProgress = new Float32Array(MAX_PARTICLES);
    this.jitterOffsets = new Float32Array(MAX_PARTICLES * 3);

    // Rendering state
    this.colors = new Float32Array(MAX_PARTICLES * 3);
    this.sizes = new Float32Array(MAX_PARTICLES);
    this.alphas = new Float32Array(MAX_PARTICLES);

    // Free list: reversed so we pop from the front of the buffer first
    this.freeList = Array.from({ length: MAX_PARTICLES }, (_, i) => MAX_PARTICLES - 1 - i);

    // Hide all particles off-screen initially
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.positions[i * 3 + 1] = -10000;
    }

    // Three.js rendering setup
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute('color', new Float32BufferAttribute(this.colors, 3));
    geometry.setAttribute('size', new Float32BufferAttribute(this.sizes, 1));
    geometry.setAttribute('alpha', new Float32BufferAttribute(this.alphas, 1));

    const material = new ShaderMaterial({
      vertexShader: ParticleShader.vertexShader,
      fragmentShader: ParticleShader.fragmentShader,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
    });

    this.points = new Points(geometry, material);
    this.points.frustumCulled = false;
    scene.add(this.points);
  }

  /**
   * Emit a particle from a given position with initial velocity.
   * Returns true if a slot was available.
   */
  emit(position: Vector3, velocity: Vector3, heat: number): boolean {
    if (this.freeList.length === 0) return false;
    const idx = this.freeList.pop()!;
    const j = idx * 3;

    // Find matching geodesic template
    const radius = position.length();
    const tmplIdx = this.templates.indexOf(findNearestTemplate(this.templates, radius));

    // Write initial state
    this.positions[j] = position.x;
    this.positions[j + 1] = position.y;
    this.positions[j + 2] = position.z;
    this.velocities[j] = velocity.x;
    this.velocities[j + 1] = velocity.y;
    this.velocities[j + 2] = velocity.z;
    this.ages[idx] = 0;
    this.heats[idx] = heat;
    this.active[idx] = 1;
    this.templateIndices[idx] = tmplIdx >= 0 ? tmplIdx : 0;
    this.templateProgress[idx] = 0;

    // Random jitter offset (lateral displacement from template path)
    this.jitterOffsets[j] = (Math.random() - 0.5) * 8;
    this.jitterOffsets[j + 1] = (Math.random() - 0.5) * 4;
    this.jitterOffsets[j + 2] = (Math.random() - 0.5) * 8;

    // Set initial color from theme ramp (outer range for fresh particles)
    const rampColor = this.theme.ramp[1]; // dark outer color
    this.colors[j] = rampColor.r;
    this.colors[j + 1] = rampColor.g;
    this.colors[j + 2] = rampColor.b;
    this.sizes[idx] = 2.0 + Math.random() * 2.0;
    this.alphas[idx] = 1.0;

    this.activeCount++;
    return true;
  }

  /**
   * Advance all active particles along their geodesic template paths.
   */
  update(dt: number): void {
    for (let i = 0; i < MAX_PARTICLES; i++) {
      if (!this.active[i]) continue;

      this.ages[i] += dt;
      this.templateProgress[i] += dt;

      const tmpl = this.templates[this.templateIndices[i]];
      const progressIdx = Math.min(
        Math.floor(this.templateProgress[i] * 2), // speed factor
        tmpl.points.length - 1
      );
      const basePos = tmpl.points[progressIdx];

      // Apply jitter offset (decays as particle spirals in for tighter orbits)
      const jitterDecay = 1.0 - progressIdx / tmpl.points.length;
      const j = i * 3;
      this.positions[j] = basePos.x + this.jitterOffsets[j] * jitterDecay;
      this.positions[j + 1] = basePos.y + this.jitterOffsets[j + 1] * jitterDecay;
      this.positions[j + 2] = basePos.z + this.jitterOffsets[j + 2] * jitterDecay;

      // Heat decay
      this.heats[i] *= 0.995;

      // Update color — hotter particles shift up the theme ramp (brighter)
      const heatT = Math.min(this.heats[i], 1.0);
      const rampIdx = Math.floor(heatT * 6) + 1; // ramp 1-7
      const rc = this.theme.ramp[Math.min(rampIdx, 7)];
      this.colors[j] = rc.r;
      this.colors[j + 1] = rc.g;
      this.colors[j + 2] = rc.b;

      // Size shrinks as particle ages, alpha fades
      this.sizes[i] = Math.max(0.5, (2.0 - this.ages[i] * 0.02));
      this.alphas[i] = Math.max(0, 1.0 - this.ages[i] * 0.01);

      // Check if consumed (past event horizon or past template end)
      const r = Math.sqrt(
        this.positions[j] ** 2 + this.positions[j + 1] ** 2 + this.positions[j + 2] ** 2
      );
      if (r < RS || progressIdx >= tmpl.points.length - 1 || this.alphas[i] <= 0) {
        this.active[i] = 0;
        this.freeList.push(i);
        this.activeCount--;
        this.positions[j + 1] = -10000; // hide off-screen
        this.alphas[i] = 0;
      }
    }

    // Mark geometry attributes for GPU upload
    const geom = this.points.geometry;
    (geom.attributes.position as Float32BufferAttribute).needsUpdate = true;
    (geom.attributes.color as Float32BufferAttribute).needsUpdate = true;
    (geom.attributes.size as Float32BufferAttribute).needsUpdate = true;
    (geom.attributes.alpha as Float32BufferAttribute).needsUpdate = true;
  }

  /**
   * Write active disk-plane particles' heat to the radial intensity texture.
   */
  writeRadialIntensity(radialTex: RadialIntensityTexture): void {
    for (let i = 0; i < MAX_PARTICLES; i++) {
      if (!this.active[i]) continue;
      const j = i * 3;
      const y = this.positions[j + 1];
      // Near disk plane (y ≈ 0)
      if (Math.abs(y) < 5) {
        const r = Math.sqrt(this.positions[j] ** 2 + this.positions[j + 2] ** 2);
        radialTex.addHeatAtRadius(r, DISK_INNER_EDGE, DISK_OUTER_EDGE, this.heats[i] * 0.1);
      }
    }
  }

  get count(): number {
    return this.activeCount;
  }
}
```

- [ ] **Step 3: Verify compilation and basic test**

Run: `npx tsc --noEmit`
Expected: PASS. The Particles class is now self-contained with CPU simulation.

- [ ] **Step 4: Commit**

```bash
git add src/renderer/Particles.ts
git commit -m "feat: rewrite particle system with CPU simulation and geodesic templates"
```

---

### Task 10b: GPU Particle Compute — WebGPU Enhancement

**Files:**
- Modify: `src/renderer/Particles.ts`
- Create: `src/renderer/shaders/particleCompute.wgsl` (or inline WGSL string)

Add WebGPU compute as an optional acceleration path on top of the working CPU system.

- [ ] **Step 1: Install WebGPU types**

Run: `npm install --save-dev @webgpu/types`

Add to `tsconfig.json` types array: `"@webgpu/types"`

- [ ] **Step 2: Add GPU init and compute dispatch to Particles**

Add these methods to the `Particles` class:

```typescript
private gpuDevice: GPUDevice | null = null;
private gpuParticleBuf: GPUBuffer | null = null;
private gpuStagingBuf: GPUBuffer | null = null;
private gpuPipeline: GPUComputePipeline | null = null;
private gpuBindGroup: GPUBindGroup | null = null;
private gpuReady = false;

async initGPU(): Promise<void> {
  if (!navigator.gpu) return;
  try {
    const adapter = await navigator.gpu.requestAdapter();
    if (!adapter) return;
    this.gpuDevice = await adapter.requestDevice();

    // Particle state buffer: position(3f) + velocity(3f) + age(1f) + heat(1f) + active(1u) = 36 bytes per particle
    const bufSize = MAX_PARTICLES * 36;
    this.gpuParticleBuf = this.gpuDevice.createBuffer({
      size: bufSize,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
    });
    this.gpuStagingBuf = this.gpuDevice.createBuffer({
      size: MAX_PARTICLES * 12, // read back positions only (vec3 = 12 bytes)
      usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
    });

    const shaderModule = this.gpuDevice.createShaderModule({
      code: PARTICLE_COMPUTE_WGSL,
    });

    this.gpuPipeline = this.gpuDevice.createComputePipeline({
      layout: 'auto',
      compute: { module: shaderModule, entryPoint: 'main' },
    });

    this.gpuBindGroup = this.gpuDevice.createBindGroup({
      layout: this.gpuPipeline.getBindGroupLayout(0),
      entries: [{ binding: 0, resource: { buffer: this.gpuParticleBuf } }],
    });

    this.gpuReady = true;
  } catch {
    this.gpuDevice = null;
  }
}
```

- [ ] **Step 3: Write WGSL compute shader**

Add as a const string in Particles.ts (or a separate file):

```wgsl
struct Particle {
  pos: vec3f,
  vel: vec3f,
  age: f32,
  heat: f32,
  active: u32,
};

@group(0) @binding(0) var<storage, read_write> particles: array<Particle>;

@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let idx = id.x;
  if (idx >= arrayLength(&particles)) { return; }
  var p = particles[idx];
  if (p.active == 0u) { return; }

  // Advance along template (simplified: use geodesic acceleration directly)
  let r2 = dot(p.pos, p.pos);
  let r5 = r2 * r2 * sqrt(r2);
  let h = cross(p.pos, p.vel);
  let h2 = dot(h, h);
  let accel = -1.5 * h2 * p.pos / max(r5, 0.001);

  p.vel += accel * 0.016; // ~60fps dt
  p.pos += p.vel * 0.016;
  p.age += 0.016;
  p.heat *= 0.995;

  // Event horizon check
  let r = length(p.pos);
  if (r < 30.0) { // RS in world units
    p.active = 0u;
    p.pos.y = -10000.0;
  }

  particles[idx] = p;
}
```

- [ ] **Step 4: Add updateGPU method and toggle**

In `update(dt)`, check `this.gpuReady` — if true, dispatch compute and readback positions; otherwise fall through to existing CPU loop.

```typescript
private async updateGPU(dt: number): Promise<void> {
  if (!this.gpuDevice || !this.gpuPipeline || !this.gpuParticleBuf) return;

  const encoder = this.gpuDevice.createCommandEncoder();
  const pass = encoder.beginComputePass();
  pass.setPipeline(this.gpuPipeline);
  pass.setBindGroup(0, this.gpuBindGroup!);
  pass.dispatchWorkgroups(Math.ceil(MAX_PARTICLES / 256));
  pass.end();

  // Copy positions from storage buffer to staging buffer for readback
  encoder.copyBufferToBuffer(this.gpuParticleBuf, 0, this.gpuStagingBuf!, 0, MAX_PARTICLES * 12);
  this.gpuDevice.queue.submit([encoder.finish()]);

  // Readback
  await this.gpuStagingBuf!.mapAsync(GPUMapMode.READ);
  const data = new Float32Array(this.gpuStagingBuf!.getMappedRange());
  this.positions.set(data);
  this.gpuStagingBuf!.unmap();
}
```

- [ ] **Step 5: Verify compilation**

Run: `npx tsc --noEmit`
Expected: PASS with @webgpu/types installed.

- [ ] **Step 6: Commit**

```bash
git add src/renderer/Particles.ts tsconfig.json package.json
git commit -m "feat: add WebGPU compute path for particle simulation"
```

---

### Task 11: Update Disruption System — Emit to GPU Particles

**Files:**
- Modify: `src/simulation/disruption.ts`
- Modify: `src/simulation/Simulation.ts`
- Modify: `src/simulation/Pool.ts`

- [ ] **Step 1: Read disruption.ts, Simulation.ts, and Pool.ts**

Read all three files fully.

- [ ] **Step 2: Modify disruption.ts to emit to GPU particle system**

In `src/simulation/disruption.ts`:
- Add `particles: Particles` as an **additional** parameter to `checkDisruption()` (keep `pool: Pool` — the pool still manages the planet/star body that's being disrupted, updating its mass and radius)
- Instead of calling `pool.acquire()` to create fragment/disk bodies, call `particles.emit()` to spawn GPU particles
- The function signature becomes: `checkDisruption(body: CelestialBody, pool: Pool, particles: Particles, dt: number)`
- Remove fragment lifecycle management (`updateFragmentLifecycle`) — particles handle their own lifecycle
- Remove `spawnStreamParticles()` — no longer needed (star streams use light-drain effect instead)
- Particle spawn position: random point on planet surface (`randomPointOnSphere(body.radius) + body.position`)
- Particle initial velocity: `body.velocity + surfaceNormal * ejectionSpeed`
- Keep the planet body mass/radius reduction logic unchanged (CPU-side, operates on the CelestialBody in the pool)

- [ ] **Step 3: Modify Pool.ts — remove fragment/disk pooling**

In `src/simulation/Pool.ts`:
- Remove `recycleOldestDisk()` method
- Remove body type checks for 'fragment' and 'disk' — only 'planet' and 'star' bodies are pooled
- Simplify `forEachActive()` to skip fragment/disk types
- Reduce default pool size (no longer need 1000 — maybe 50 for planets + stars)

- [ ] **Step 4: Modify Simulation.ts to wire new particle system**

In `src/simulation/Simulation.ts`:
- Accept `particles: Particles` in constructor, store as `this.particles`
- In `step()`: call `checkDisruption(body, this.pool, this.particles, dt)` — both pool (for body management) and particles (for emission)
- Remove CPU-side fragment/disk body iteration — no more `forEachActive` loops that process fragment/disk body types
- Remove the old accretion brightness tracking (`diskBrightness`, `diskInnerGlow`, etc.) — the radial intensity texture replaces this
- Keep planet/star orbital mechanics: gravity computation and `verletStep()` still run on planet/star bodies via the pool

- [ ] **Step 5: Verify compilation**

Run: `npx tsc --noEmit`
Expected: PASS — may need to update `main.ts` imports temporarily.

- [ ] **Step 6: Commit**

```bash
git add src/simulation/disruption.ts src/simulation/Simulation.ts src/simulation/Pool.ts
git commit -m "feat: wire disruption system to GPU particle emitter"
```

---

## Phase 4: Star Light-Drain Effect

### Task 12: Star Shader — Luminosity Drain

**Files:**
- Modify: `src/renderer/shaders/starShader.ts`
- Modify: `src/renderer/Bodies.ts`

- [ ] **Step 1: Read current starShader.ts**

Read `src/renderer/shaders/starShader.ts` fully.

- [ ] **Step 2: Add luminosity drain to star shader**

In `src/renderer/shaders/starShader.ts`:
- Add `iLuminosityDrain` per-instance attribute (float, 0–1)
- In fragment shader:
  - Multiply final brightness by `(1.0 - iLuminosityDrain)`
  - Slow down noise animation speed: `effectiveTime = uTime * (1.0 - iLuminosityDrain * 0.8)`
  - At high drain (>0.8), shift color toward dark red/ember
- In vertex shader:
  - Scale model matrix by `(1.0 - iLuminosityDrain * 0.6)` to shrink the star visually

In `src/renderer/Bodies.ts`:
- Add `iLuminosityDrain` instanced Float32BufferAttribute for stars
- Sync from `body.luminosityDrain` each frame

- [ ] **Step 3: Verify compilation and visual test**

Run: `npx tsc --noEmit && npx vite dev`
Expected: Stars render normally (luminosityDrain = 0). Manually setting it should dim/shrink the star.

- [ ] **Step 4: Commit**

```bash
git add src/renderer/shaders/starShader.ts src/renderer/Bodies.ts
git commit -m "feat: add luminosity drain visual effect to star shader"
```

---

### Task 13: Star Light-Drain Simulation + Streamer

**Files:**
- Modify: `src/simulation/disruption.ts`
- Modify: `src/renderer/StarStream.ts`
- Modify: `src/renderer/shaders/streamShader.ts`

- [ ] **Step 1: Add star light-drain logic to disruption.ts**

In `src/simulation/disruption.ts`, add a function:

```typescript
export function updateStarLightDrain(
  body: CelestialBody,
  radialTex: RadialIntensityTexture,
  dt: number,
): void {
  if (body.type !== 'star' || !body.active || body.held) return;

  const dist = body.position.length();
  const captureThreshold = rocheLimit(body) * 1.5; // stars affected at larger distance

  if (dist > captureThreshold) return;

  // Drain rate increases as star gets closer
  const proximity = 1 - (dist / captureThreshold);
  const drainRate = proximity * proximity * 2.0 * dt;
  body.luminosityDrain = Math.min(1, body.luminosityDrain + drainRate);

  // Write cascade to radial texture — fast sweep from outer to inner
  // The "front" of the cascade moves inward over ~0.5-1 second
  const cascadeProgress = body.luminosityDrain;
  const cascadeRadius = DISK_OUTER_EDGE - cascadeProgress * (DISK_OUTER_EDGE - DISK_INNER_EDGE);
  const cascadeWidth = (DISK_OUTER_EDGE - DISK_INNER_EDGE) * 0.15;

  // Write a gaussian pulse at the cascade front
  for (let i = 0; i < 20; i++) {
    const r = cascadeRadius + (i - 10) * (cascadeWidth / 10);
    const gaussian = Math.exp(-0.5 * ((i - 10) / 3) ** 2);
    radialTex.addHeatAtRadius(r, DISK_INNER_EDGE, DISK_OUTER_EDGE, gaussian * 0.5 * drainRate);
  }

  // Star fully drained — deactivate
  if (body.luminosityDrain >= 1) {
    body.active = false;
    body.radius = 0;
  }
}
```

- [ ] **Step 2: Modify StarStream.ts for light-drain streamer**

Read `src/renderer/StarStream.ts` fully, then modify:
- Instead of only connecting fragment particles to their parent star, also render a **luminous streamer** from draining stars to the BH origin
- When `body.luminosityDrain > 0` and `body.type === 'star'`:
  - Generate a ribbon from the star's position toward (0,0,0) along a geodesic arc
  - Width tapers from thick at star to thin near BH
  - Color uses brightest theme ramp color
  - Opacity scales with `luminosityDrain` — faint at start, intense at peak
  - Animated flow ripple (already exists in streamShader)

- [ ] **Step 3: Update streamShader for brighter streamer effect**

In `src/renderer/shaders/streamShader.ts`:
- Add a `uniform float uStreamerIntensity` to control the brightness boost for light-drain streamers
- When intensity > 0: boost color toward white, increase glow

- [ ] **Step 4: Wire star light-drain into Simulation.ts**

In `src/simulation/Simulation.ts`, in the `step()` method:
- For each active star body: call `updateStarLightDrain(body, radialTexture, dt)`
- Pass the radial texture instance (from RayTracer)

- [ ] **Step 5: Verify compilation and visual test**

Run: `npx tsc --noEmit && npx vite dev`
Expected: Stars near the BH should start draining — dimming, shrinking, with a luminous streamer and ring cascade.

- [ ] **Step 6: Commit**

```bash
git add src/simulation/disruption.ts src/renderer/StarStream.ts src/renderer/shaders/streamShader.ts src/simulation/Simulation.ts
git commit -m "feat: add star light-drain effect with luminous streamer and ring cascade"
```

---

## Phase 5: Integration & Cleanup

### Task 14: Wire Everything in main.ts

**Files:**
- Modify: `src/main.ts`

- [ ] **Step 1: Read current main.ts**

Read `src/main.ts` fully to understand the current init and game loop.

- [ ] **Step 2: Update main.ts initialization**

Key changes:
- Import `RayTracer`, `generateTheme`, `buildGeodesicTemplates`, new `Particles`
- Generate theme at startup: `const theme = generateTheme()`
- Build geodesic templates: `const templates = buildGeodesicTemplates()`
- Create ray-tracer: `const rayTracer = new RayTracer(renderer, theme)`
- Create new particle system: `const particles = new Particles(templates)`
- Pass `particles` and `rayTracer.radialTexture` to `Simulation` constructor
- Remove old `BlackHole` and `AccretionDisk` instantiation
- Add `rayTracer.radialTexture` and `particles` to scene

- [ ] **Step 3: Update game loop**

In the animation loop:
1. `simulation.update(dt)` — still runs planet/star orbits + disruption (now emits to GPU particles)
2. `particles.update(dt)` — runs GPU compute or CPU fallback
3. `particles.writeRadialIntensity(rayTracer.radialTexture)` — bridge to ray-tracer
4. `rayTracer.render(renderer)` — ray-trace BH layer
5. `bodies.sync(simulation, time)` — sync planet/star visuals
6. `starStream.sync(simulation, camera, time)` — sync streamers
7. `sceneManager.render(...)` — composite and post-process

Remove old sync calls for `BlackHole.update()` and `AccretionDisk.update()`.

- [ ] **Step 4: Verify compilation and run**

Run: `npx tsc --noEmit && npx vite dev`
Expected: Full pipeline working — planets get disrupted, particles spiral in, feed the ray-traced disk, rings light up. Stars drain with streamers.

- [ ] **Step 5: Commit**

```bash
git add src/main.ts
git commit -m "feat: wire complete pipeline — theme, ray-tracer, GPU particles, disruption"
```

---

### Task 15: Remove Old Rendering Code

**Files:**
- Remove: `src/renderer/AccretionDisk.ts`
- Remove: `src/renderer/BlackHole.ts`
- Remove: `src/renderer/shaders/diskShader.ts`
- Remove: `src/renderer/shaders/lensingShader.ts`

- [ ] **Step 1: Delete old files**

```bash
rm src/renderer/AccretionDisk.ts
rm src/renderer/BlackHole.ts
rm src/renderer/shaders/diskShader.ts
rm src/renderer/shaders/lensingShader.ts
```

- [ ] **Step 2: Remove all imports of deleted files**

Search all `.ts` files for imports from the deleted modules and remove them. Key files to check:
- `src/main.ts` — remove `BlackHole` and `AccretionDisk` imports
- `src/renderer/SceneManager.ts` — remove old `LensingShader` import (should already be replaced)

- [ ] **Step 3: Verify compilation**

Run: `npx tsc --noEmit`
Expected: PASS — no dangling references to removed files.

- [ ] **Step 4: Commit**

```bash
git add -A
git commit -m "refactor: remove old sprite-based BH, accretion disk, and lensing shader"
```

---

### Task 16: Final Tuning & Polish

**Files:**
- Various — constants.ts, shaders, RayTracer.ts

- [ ] **Step 1: Add starfield lensing to ray-tracer**

The spec says the background starfield should be subtly lensed by the BH even when no matter is present. The existing `Starfield.ts` renders as Three.js Points in the scene layer — these get warped by the post-process `LensingWarpShader`. Verify this produces visible starfield distortion near the BH center. If the distortion isn't visible enough:
- Increase `uStrength` baseline in `SceneManager.updateLensing()` when no activity is present (a subtle 0.3-0.5 warp even at rest)
- This creates the "something is there" effect with zero disk glow

- [ ] **Step 2: Tune ray-tracer visual quality**

Adjust in `src/renderer/shaders/geodesicShader.ts` and `src/constants.ts`:
- Step count (RAY_STEPS) — find the sweet spot between quality and performance
- Adaptive step parameters — ensure near-BH detail is good
- Disk color sampling — verify theme ramp interpolation looks smooth
- Verify BH is completely invisible when no matter is present

- [ ] **Step 3: Tune disruption parameters**

Adjust in `src/constants.ts` and `src/simulation/disruption.ts`:
- Roche limit — when does stripping start
- Stripping rate curve — should feel gradual then explosive
- Particle emission rate — should look dense but not chug
- Dissolution noise frequency — should create interesting visual patterns

- [ ] **Step 4: Tune star light-drain cascade**

Adjust cascade speed, streamer brightness, ring pulse width:
- Cascade duration: ~0.5–1.0s from outer to inner
- Streamer intensity vs bloom — should glow dramatically
- Ring pulse shape — gaussian width, peak intensity

- [ ] **Step 5: Tune compositing and post-processing**

Adjust in `src/renderer/SceneManager.ts`:
- Bloom intensity and threshold — should make rings glow without washing out
- Lensing warp strength — should visibly distort near BH without artifacts
- BH shadow occlusion — scene objects behind BH should disappear cleanly

- [ ] **Step 6: Performance check**

Run with browser devtools Performance tab:
- Verify 60fps with ~100K particles on target hardware
- Check GPU memory usage
- Profile the ray-trace pass — should be cheap when cached
- Profile the particle update — compute vs readback time

- [ ] **Step 7: Commit**

```bash
git add -A
git commit -m "chore: tune visual parameters for quality, performance, and epic factor"
```

---

### Task 17: Update Demo Scenes

**Files:**
- Modify: `src/simulation/demo.ts`

- [ ] **Step 1: Update demo spawns for new system**

In `src/simulation/demo.ts`:
- Update `spawnPlanet()` and `spawnStar()` to use theme-derived colors
- Add a new demo mode: `demo=showcase` that spawns a planet and star simultaneously to show both effects
- Verify existing demo modes still work with the new rendering pipeline

- [ ] **Step 2: Verify all demo modes**

Run: `npx vite dev` and test:
- `?demo=planet` — planet orbits and gets disrupted, particles cascade through rings
- `?demo=star` — star drains with luminous streamer
- `?demo=showcase` — both effects simultaneously

- [ ] **Step 3: Commit**

```bash
git add src/simulation/demo.ts
git commit -m "feat: update demo scenes for new rendering pipeline"
```

import { Vector2, Vector3 } from 'three';
import { RAY_STEPS } from '../../constants.ts';

export const GeodesicShader = {
  uniforms: {
    uResolution:   { value: new Vector2(1, 1) },
    uCameraPos:    { value: new Vector3(0, 0, 10) },
    uCameraDir:    { value: new Vector3(0, 0, -1) },
    uCameraUp:     { value: new Vector3(0, 1, 0) },
    uCameraRight:  { value: new Vector3(1, 0, 0) },
    uFov:          { value: 1.0 },
    uRS:           { value: 1.0 },
    uSteps:        { value: RAY_STEPS },
    uDiskInner:    { value: 1.5 },
    uDiskOuter:    { value: 6.0 },
    uRadialTex:    { value: null },
    uRamp0:        { value: new Vector3(1.0, 0.9, 0.7) },
    uRamp1:        { value: new Vector3(1.0, 0.6, 0.2) },
    uRamp2:        { value: new Vector3(0.9, 0.3, 0.05) },
    uRamp3:        { value: new Vector3(0.5, 0.1, 0.02) },
    uRamp4:        { value: new Vector3(0.25, 0.06, 0.01) },
    uRamp5:        { value: new Vector3(0.12, 0.03, 0.005) },
    uRamp6:        { value: new Vector3(0.05, 0.01, 0.002) },
    uRamp7:        { value: new Vector3(0.01, 0.003, 0.001) },
    uHasBackground: { value: false },
  },

  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,

  fragmentShader: /* glsl */ `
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
    uniform vec3 uRamp0;
    uniform vec3 uRamp1;
    uniform vec3 uRamp2;
    uniform vec3 uRamp3;
    uniform vec3 uRamp4;
    uniform vec3 uRamp5;
    uniform vec3 uRamp6;
    uniform vec3 uRamp7;
    uniform bool uHasBackground;

    varying vec2 vUv;

    // Sample the 8-stop color ramp based on a [0,1] parameter t.
    // t=0 maps to inner (hot/bright), t=1 maps to outer (dark/cool).
    vec3 sampleRamp(float t) {
      t = clamp(t, 0.0, 1.0);
      float idx = t * 7.0;
      int i = int(floor(idx));
      float f = fract(idx);

      vec3 stops[8];
      stops[0] = uRamp0;
      stops[1] = uRamp1;
      stops[2] = uRamp2;
      stops[3] = uRamp3;
      stops[4] = uRamp4;
      stops[5] = uRamp5;
      stops[6] = uRamp6;
      stops[7] = uRamp7;

      vec3 a = stops[clamp(i,     0, 7)];
      vec3 b = stops[clamp(i + 1, 0, 7)];
      return mix(a, b, f);
    }

    // Sample the disk at a given crossing radius in world-RS units.
    // Returns an RGB colour scaled by the radial intensity texture.
    vec3 sampleDisk(float radius) {
      // Map radius from [uDiskInner, uDiskOuter] → [0, 1] UV.
      float diskRange = uDiskOuter - uDiskInner;
      float u = clamp((radius - uDiskInner) / diskRange, 0.0, 1.0);

      // Sample 1×512 intensity texture (particle heat).
      float particleHeat = texture2D(uRadialTex, vec2(u, 0.5)).r;

      // r^(-3) radial falloff: bright inner -> dim outer
      float baseIntensity = pow(1.0 - u * 0.85, 3.0);
      float intensity = baseIntensity * 0.35 + particleHeat;

      // Ramp: inner is hot (t≈0), outer is cool (t≈1).
      vec3 rampColor = sampleRamp(u);

      return rampColor * intensity;
    }

    void main() {
      // ── Build ray direction from pixel UV ────────────────────────
      // Map vUv [0,1]² → NDC [-1,1]².
      vec2 ndc = (vUv - 0.5) * 2.0;
      ndc.x *= uResolution.x / uResolution.y; // correct for aspect ratio

      vec3 rayDir = normalize(
        uCameraDir
        + uCameraRight * ndc.x * uFov
        + uCameraUp    * ndc.y * uFov
      );

      // ── Geodesic integration state ────────────────────────────────
      vec3 pos = uCameraPos;
      vec3 vel = rayDir;

      // Conserved angular momentum squared: h² = |pos × vel|²
      vec3 hVec = cross(pos, vel);
      float h2   = dot(hVec, hVec);

      // Step base — must be large enough for rays to traverse from camera (~30 RS)
      // to the disk region (~1.5–9 RS) within uSteps iterations.
      float stepBase = 0.2;

      // Front-to-back compositing accumulators.
      vec3  accColor = vec3(0.0);
      float accAlpha = 0.0;

      vec3 oldPos = pos;

      float escapeRadius = uDiskOuter * 8.0; // far enough to call it "escaped"

      for (int i = 0; i < 512; i++) {
        if (i >= uSteps) break;

        float r = length(pos);

        // Adaptive step: coarser far from BH, finer near it.
        float step = stepBase * (1.0 + log(max(r, 1.0)));

        oldPos = pos;

        // Leapfrog half-kick (position update first for Störmer–Verlet style).
        pos += vel * step;

        // Schwarzschild geodesic acceleration (Newtonian-trick form):
        //   accel = -1.5 * h² * pos / |pos|⁵
        float rNew   = length(pos);
        float r5     = rNew * rNew * rNew * rNew * rNew;
        vec3  accel  = -1.5 * h2 * pos / max(r5, 0.001);

        vel += accel * step;

        // ── Event horizon check ───────────────────────────────────
        if (rNew < uRS) {
          // Ray absorbed — stop with whatever disk colour accumulated.
          // Force alpha to 1.0 and color to 0.0 so it blocks the background scene with pure black.
          accColor = vec3(0.0);
          accAlpha = 1.0;
          break;
        }

        // ── Disk plane crossing check ─────────────────────────────
        // The accretion disk lies in the y=0 plane.
        if (oldPos.y * pos.y < 0.0) {
          // Linear interpolation to find the y=0 crossing point.
          float frac    = oldPos.y / (oldPos.y - pos.y);
          vec3  cross3  = oldPos + frac * (pos - oldPos);
          float crossR  = length(cross3);

          if (crossR >= uDiskInner * uRS && crossR <= uDiskOuter * uRS) {
            // Map crossing radius into disk RS-units for sampleDisk.
            float radiusRS = crossR / uRS;
            vec3 diskColor = sampleDisk(radiusRS);

            // Front-to-back compositing.
            // Treat the disk as a thin sheet with partial opacity.
            float diskAlpha = clamp(length(diskColor) * 1.2, 0.0, 0.85);
            float blend     = diskAlpha * (1.0 - accAlpha);
            accColor += diskColor * blend;
            accAlpha += blend;

            // Early exit once nearly opaque.
            if (accAlpha > 0.98) break;
          }
        }

        // ── Escape check ─────────────────────────────────────────
        if (rNew > escapeRadius) break;
      }

      // Pure black background — disk glow only.
      gl_FragColor = vec4(accColor, accAlpha);
    }
  `,
};

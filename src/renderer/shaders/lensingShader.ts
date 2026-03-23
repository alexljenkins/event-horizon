import { Vector2 } from 'three';

export const LensingShader = {
  uniforms: {
    tDiffuse: { value: null },
    uCenter: { value: new Vector2(0.5, 0.5) },
    uRadius: { value: 0.02 },
    uStrength: { value: 0.8 },
    uBrightness: { value: 0.0 },
  },

  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,

  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec2 uCenter;
    uniform float uRadius;
    uniform float uStrength;
    uniform float uBrightness;
    varying vec2 vUv;

    void main() {
      vec2 delta = vUv - uCenter;
      float dist = length(delta);

      // Einstein ring distortion — bends light around the BH
      float rSq = uRadius * uRadius;
      float distortion = 1.0 + uStrength * rSq / (dist * dist + 0.0001);

      vec2 distortedUV = uCenter + delta / distortion;

      // Clamp to valid UV range
      distortedUV = clamp(distortedUV, 0.0, 1.0);

      // Darken inside event horizon
      float mask = smoothstep(uRadius * 0.6, uRadius * 1.5, dist);

      vec4 color = texture2D(tDiffuse, distortedUV);

      // Add a restrained photon ring glow at the distortion boundary.
      float ringDist = abs(dist - uRadius * 1.5);
      float ringGlow = exp(-ringDist * ringDist / (uRadius * uRadius * 0.18)) * 0.028 * uStrength * uBrightness;
      color.rgb += vec3(1.0, 0.78, 0.42) * ringGlow;

      gl_FragColor = color * mask;
    }
  `,
};

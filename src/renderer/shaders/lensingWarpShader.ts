import { Vector2 } from 'three';

export const LensingWarpShader = {
  uniforms: {
    tDiffuse: { value: null },
    tRayTrace: { value: null },
    uCenter: { value: new Vector2(0.5, 0.5) },
    uRadius: { value: 0.15 },
    uStrength: { value: 1.5 },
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
    uniform sampler2D tRayTrace;
    uniform vec2 uCenter;
    uniform float uRadius;
    uniform float uStrength;
    varying vec2 vUv;

    void main() {
      // Compute delta from UV to BH center
      vec2 delta = vUv - uCenter;
      float dist = length(delta);
      vec2 dir = dist > 0.0 ? delta / dist : vec2(0.0);

      // Gravitational lensing warp for pixels outside half the BH radius
      vec2 warpedUv = vUv;
      if (dist > uRadius * 0.5) {
        float normDist = dist / uRadius;
        float warpFactor = uStrength / (normDist * normDist);
        // Smoothstep to prevent artifacts at edges
        float blend = smoothstep(uRadius * 0.5, uRadius * 1.5, dist);
        warpFactor *= (1.0 - blend);
        warpedUv = vUv + dir * warpFactor * 0.01;
      }

      // Sample scene texture at warped UV
      vec4 sceneColor = texture2D(tDiffuse, warpedUv);

      // Sample ray-trace texture at original UV (already geometrically correct)
      vec4 rayColor = texture2D(tRayTrace, vUv);

      // Inside-BH occlusion mask
      float insideBH = 1.0 - smoothstep(uRadius * 0.4, uRadius * 0.6, dist);

      // Dim scene objects inside the BH
      sceneColor.rgb *= (1.0 - insideBH);

      // Additive composite
      vec3 final = sceneColor.rgb + rayColor.rgb;

      gl_FragColor = vec4(final, 1.0);
    }
  `,
};

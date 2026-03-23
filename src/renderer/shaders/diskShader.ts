export const DiskShader = {
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    varying vec3 vLocalPos;

    void main() {
      vUv = uv;
      vLocalPos = position;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,

  fragmentShader: /* glsl */ `
    uniform float uTime;
    uniform float uBaseBrightness;
    uniform float uInnerGlow;
    uniform float uMidGlow;
    uniform float uOuterGlow;
    uniform float uHaloGlow;
    uniform float uInnerRadius;
    uniform float uOuterRadius;
    uniform vec3 uInnerColor;
    uniform vec3 uMidColor;
    uniform vec3 uOuterColor;
    uniform float uFront;
    uniform float uFrontWidth;
    uniform float uIsHalo;

    varying vec2 vUv;
    varying vec3 vLocalPos;

    float hash(vec2 p) {
      return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
    }

    float noise(vec2 p) {
      vec2 i = floor(p);
      vec2 f = fract(p);
      f = f * f * (3.0 - 2.0 * f);
      float a = hash(i);
      float b = hash(i + vec2(1.0, 0.0));
      float c = hash(i + vec2(0.0, 1.0));
      float d = hash(i + vec2(1.0, 1.0));
      return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
    }

    void main() {
      float dist = length(vLocalPos.xy);
      float t = clamp((dist - uInnerRadius) / (uOuterRadius - uInnerRadius), 0.0, 1.0);
      float angle = atan(vLocalPos.y, vLocalPos.x);

      float radialFalloff = exp(-t * 1.9) * smoothstep(0.0, 0.008, t);
      float rotatedAngle = angle + uTime * (1.5 - t * 0.8);
      vec2 noiseCoord = vec2(rotatedAngle * 3.0, t * 8.0);
      float turb = noise(noiseCoord) * 0.5 + noise(noiseCoord * 2.5) * 0.3 + 0.2;
      float streaks = 0.6 + 0.4 * sin(rotatedAngle * 8.0 + turb * 3.0);
      turb *= streaks;
      float ringLines = 0.74 + 0.26 * sin((1.0 - t) * 180.0 + rotatedAngle * 2.2);

      float frontT = clamp((uFront - uInnerRadius) / (uOuterRadius - uInnerRadius), 0.0, 1.0);
      float frontWidth = max(0.04, uFrontWidth);
      float inflowBand = exp(-pow((t - frontT) / frontWidth, 2.0));
      float flowMask = smoothstep(frontT - frontWidth * 1.8, frontT + frontWidth * 0.35, t);

      float innerBand = exp(-pow(t / 0.055, 2.0)) * uInnerGlow;
      float midBand = exp(-pow((t - 0.22) / 0.14, 2.0)) * uMidGlow;
      float outerBand = exp(-pow((t - 0.68) / 0.24, 2.0)) * uOuterGlow;
      float eventHorizonEdge = exp(-pow(t / 0.022, 2.0)) * (0.24 + uInnerGlow * 0.65);
      float doppler = 0.88 + 0.16 * cos(angle - 0.45);

      vec3 color = mix(uInnerColor, uMidColor, smoothstep(0.0, 0.3, t));
      color = mix(color, uOuterColor, smoothstep(0.2, 1.0, t));
      color *= doppler;
      color *= ringLines;

      float alpha = radialFalloff * turb * (uBaseBrightness + (outerBand + midBand + innerBand + eventHorizonEdge) * flowMask);
      alpha += inflowBand * (0.08 + uInnerGlow * 0.24 + uHaloGlow * 0.08) * (0.72 + 0.28 * radialFalloff);

      if (uIsHalo > 0.5) {
        float topImage = smoothstep(-0.12, 0.28, sin(angle));
        float bottomImage = smoothstep(-0.96, -0.18, sin(angle)) * 0.22;
        float haloMask = max(topImage, bottomImage);
        alpha = (uBaseBrightness * 0.55 + (innerBand * 0.65 + midBand * 0.34 + outerBand * 0.12 + eventHorizonEdge * 0.58) * flowMask + inflowBand * (0.1 + uHaloGlow * 0.28)) * haloMask;
        alpha *= 0.7 + turb * 0.3;
        alpha *= 0.42 + uHaloGlow;
        color = mix(color, uInnerColor * 1.2, 0.55);
      }

      alpha = clamp(alpha, 0.0, 1.0);
      gl_FragColor = vec4(color * alpha * 2.2, alpha);
    }
  `,
};

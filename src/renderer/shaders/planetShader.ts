import { Vector3 } from 'three';
import { ROCHE_BASE } from '../../constants.ts';

export const PlanetShader = {
  uniforms: {
    uBlackHolePos: { value: new Vector3(0, 0, 0) },
    uRocheLimit: { value: ROCHE_BASE },
    uTime: { value: 0 },
  },

  vertexShader: /* glsl */ `
    attribute vec3 iColor;
    attribute float iDisruption;
    varying vec3 vColor;
    varying vec3 vWorldPos;
    varying vec3 vNormal;
    varying vec3 vLocalPos;
    varying vec3 vObjectPos;
    varying float vDisruption;

    void main() {
      vColor = iColor;
      vDisruption = iDisruption;
      vec4 worldPos = modelMatrix * instanceMatrix * vec4(position, 1.0);
      vNormal = normalize((modelMatrix * instanceMatrix * vec4(normal, 0.0)).xyz);

      vObjectPos = position;
      vLocalPos = position;
      vWorldPos = worldPos.xyz;
      gl_Position = projectionMatrix * viewMatrix * worldPos;
    }
  `,

  fragmentShader: /* glsl */ `
    uniform vec3 uBlackHolePos;
    uniform float uRocheLimit;

    varying vec3 vColor;
    varying vec3 vWorldPos;
    varying vec3 vNormal;
    varying vec3 vObjectPos;
    varying float vDisruption;

    // 3D hash-based value noise
    float hash3(vec3 p) {
      p = fract(p * vec3(127.1, 311.7, 74.7));
      p += dot(p, p.zyx + 31.32);
      return fract((p.x + p.y) * p.z);
    }

    float snoise(vec3 p) {
      vec3 i = floor(p);
      vec3 f = fract(p);
      f = f * f * (3.0 - 2.0 * f);
      return mix(
        mix(
          mix(hash3(i + vec3(0,0,0)), hash3(i + vec3(1,0,0)), f.x),
          mix(hash3(i + vec3(0,1,0)), hash3(i + vec3(1,1,0)), f.x),
          f.y
        ),
        mix(
          mix(hash3(i + vec3(0,0,1)), hash3(i + vec3(1,0,1)), f.x),
          mix(hash3(i + vec3(0,1,1)), hash3(i + vec3(1,1,1)), f.x),
          f.y
        ),
        f.z
      ) * 2.0 - 1.0;
    }

    void main() {
      float noise = snoise(vObjectPos * 3.0);
      if (noise < vDisruption * 1.2 - 0.2) discard;

      float distToBH = length(vWorldPos - uBlackHolePos);
      vec3 dirToBH = normalize(uBlackHolePos - vWorldPos);
      vec3 normal = normalize(vNormal);
      vec3 viewDir = normalize(cameraPosition - vWorldPos);

      float rim = 1.0 - max(dot(viewDir, normal), 0.0);
      float diffuse = 0.45 + 0.35 * max(dot(normal, normalize(vec3(0.3, 0.8, 0.55))), 0.0);
      float bhFacing = max(dot(normal, dirToBH), 0.0);
      float heatFactor = smoothstep(uRocheLimit * 2.2, uRocheLimit * 0.95, distToBH);

      vec3 pastel = mix(vColor, vec3(1.0), 0.06);
      vec3 tidalTint = vec3(1.0, 0.84, 0.72) * heatFactor * bhFacing * 0.08;

      vec3 finalColor = pastel * diffuse;
      finalColor += pastel * 0.18;
      finalColor += vec3(0.82, 0.86, 0.92) * pow(rim, 2.7) * 0.06;
      finalColor += tidalTint;

      gl_FragColor = vec4(finalColor, 1.0);
    }
  `,
};

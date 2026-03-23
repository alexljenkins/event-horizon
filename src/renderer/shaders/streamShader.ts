export const StreamShader = {
  vertexShader: /* glsl */ `
    attribute float alpha;

    varying vec2 vUv;
    varying vec3 vColor;
    varying float vAlpha;

    void main() {
      vUv = uv;
      vColor = color;
      vAlpha = alpha;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,

  fragmentShader: /* glsl */ `
    uniform float uTime;
    uniform float uStreamerIntensity;

    varying vec2 vUv;
    varying vec3 vColor;
    varying float vAlpha;

    void main() {
      // Distance from ribbon centre (0 at centre, 1 at edges)
      float d = abs(vUv.y - 0.5) * 2.0;

      // Flowing brightness ripples along the stream
      float flow = sin(vUv.x * 18.0 + uTime * 3.5) * 0.5 + 0.5;
      float flowMod = 0.88 + flow * 0.12;

      // Cross-section: tight gaussian core + broad soft glow
      float core = exp(-d * d * 5.0);
      float edge = smoothstep(1.0, 0.35, d);
      float intensity = (core * 0.6 + edge * 0.4) * flowMod;

      float alpha = intensity * vAlpha;
      if (alpha < 0.001) discard;

      // Brighten the core toward white
      vec3 color = vColor * (0.65 + core * 0.7);

      // Boost brightness for light-drain streamers
      color *= (1.0 + uStreamerIntensity * 2.0);

      gl_FragColor = vec4(color, alpha);
    }
  `,
};

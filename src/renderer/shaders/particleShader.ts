export const ParticleShader = {
  vertexShader: /* glsl */ `
    attribute float size;
    attribute float alpha;

    varying vec3 vColor;
    varying float vAlpha;

    void main() {
      vColor = color;
      vAlpha = alpha;

      vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
      gl_PointSize = max(1.5, size * (260.0 / max(25.0, -mvPosition.z)));
      gl_Position = projectionMatrix * mvPosition;
    }
  `,

  fragmentShader: /* glsl */ `
    varying vec3 vColor;
    varying float vAlpha;

    void main() {
      vec2 centered = gl_PointCoord - 0.5;
      float dist = length(centered);
      float falloff = smoothstep(0.5, 0.05, dist);
      float core = smoothstep(0.24, 0.0, dist);
      float alpha = clamp(falloff * vAlpha, 0.0, 1.0);

      if (alpha <= 0.001) discard;

      vec3 color = vColor * (0.75 + core * 0.8);
      gl_FragColor = vec4(color, alpha);
    }
  `,
};

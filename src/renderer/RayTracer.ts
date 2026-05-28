import {
  WebGLRenderer,
  WebGLRenderTarget,
  HalfFloatType,
  LinearFilter,
  OrthographicCamera,
  PerspectiveCamera,
  Scene,
  PlaneGeometry,
  Mesh,
  ShaderMaterial,
  Vector2,
  Vector3,
} from 'three';
import type { Theme } from '../theme/ThemeGenerator.ts';
import { RadialIntensityTexture } from './RadialIntensityTexture.ts';
import { GeodesicShader } from './shaders/geodesicShader.ts';
import {
  RS,
  DISK_INNER_EDGE,
  DISK_OUTER_EDGE,
  RAY_STEPS,
  RAY_INCLINATION,
} from '../constants.ts';

export class RayTracer {
  readonly renderTarget: WebGLRenderTarget;
  readonly radialTexture: RadialIntensityTexture;

  private readonly quadCamera: OrthographicCamera;
  private readonly quadScene: Scene;
  private readonly material: ShaderMaterial;
  private cachedFrame = false;

  constructor(renderer: WebGLRenderer, theme: Theme) {
    // Half-resolution render target
    const size = renderer.getSize(new Vector2());
    const halfW = Math.max(1, Math.floor(size.x / 2));
    const halfH = Math.max(1, Math.floor(size.y / 2));

    this.renderTarget = new WebGLRenderTarget(halfW, halfH, {
      type: HalfFloatType,
      minFilter: LinearFilter,
      magFilter: LinearFilter,
    });

    // Radial intensity texture for disk heat
    this.radialTexture = new RadialIntensityTexture();

    // Fullscreen quad setup
    this.quadCamera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quadScene = new Scene();

    // ── Compute fixed camera position at ~15° inclination ──────────
    const inclRad = (RAY_INCLINATION * Math.PI) / 180;
    const camDist = 30; // in RS units
    const camPosVec = new Vector3(
      0,
      Math.sin(inclRad) * camDist,
      Math.cos(inclRad) * camDist,
    );
    const camDir = camPosVec.clone().negate().normalize();
    const up = Math.abs(camDir.y) > 0.99 ? new Vector3(0, 0, -1) : new Vector3(0, 1, 0);
    const camRight = new Vector3().crossVectors(camDir, up).normalize();
    const camUp = new Vector3().crossVectors(camRight, camDir).normalize();

    // ── Shader material with GeodesicShader uniforms ───────────────
    this.material = new ShaderMaterial({
      uniforms: {
        // Clone the shader's default uniforms so each instance is independent
        ...Object.fromEntries(
          Object.entries(GeodesicShader.uniforms).map(([k, v]) => [k, { value: v.value }]),
        ),
      },
      vertexShader: GeodesicShader.vertexShader,
      fragmentShader: GeodesicShader.fragmentShader,
      transparent: true,
      depthTest: false,
      depthWrite: false,
    });

    // Set physics/geometry constants
    // Shader works in RS-normalized units where RS = 1.0
    this.material.uniforms['uRS'].value = 1.0;
    this.material.uniforms['uSteps'].value = RAY_STEPS;
    // Shader expects disk radii in RS-units
    this.material.uniforms['uDiskInner'].value = DISK_INNER_EDGE / RS;
    this.material.uniforms['uDiskOuter'].value = DISK_OUTER_EDGE / RS;

    // Camera vectors
    this.material.uniforms['uCameraPos'].value = camPosVec;
    this.material.uniforms['uCameraDir'].value = camDir;
    this.material.uniforms['uCameraRight'].value = camRight;
    this.material.uniforms['uCameraUp'].value = camUp;

    // Field-of-view factor (tan of half-angle; 0.8 ≈ 77° horizontal FOV)
    this.material.uniforms['uFov'].value = 0.8;

    // Resolution
    this.material.uniforms['uResolution'].value = new Vector2(halfW, halfH);

    // Radial intensity texture
    this.material.uniforms['uRadialTex'].value = this.radialTexture.texture;

    // Theme ramp colors (uRamp0 = inner/hot, uRamp7 = outer/dark)
    // Theme ramp: index 0 = outer/darkest, index 7 = inner/white-hot
    // Shader uRamp0 = inner (t=0 in the shader maps to hot), so we invert
    for (let i = 0; i < 8; i++) {
      const shaderIdx = i;          // uRamp0 .. uRamp7 in shader (0=inner hot)
      const themeIdx = 7 - i;       // theme ramp 7=inner/bright, 0=outer/dark
      const color = theme.ramp[themeIdx];
      this.material.uniforms[`uRamp${shaderIdx}`].value = new Vector3(
        color.r,
        color.g,
        color.b,
      );
    }

    // Fullscreen quad mesh
    const geometry = new PlaneGeometry(2, 2);
    const mesh = new Mesh(geometry, this.material);
    this.quadScene.add(mesh);
  }

  /** Update the ray tracer camera to match the main scene camera's distance and inclination. */
  updateCamera(mainCamera: PerspectiveCamera): void {
    // The ray tracer works in RS-normalized units.
    // mainCamera.position is in world units. RS = 30 world units.
    const worldDist = mainCamera.position.length();
    const camDistRS = worldDist / RS;

    // Calculate inclination from the main camera's position (angle from XZ plane)
    const normalizedPos = mainCamera.position.clone().normalize();
    const inclination = Math.asin(normalizedPos.y); // radians

    const camPosVec = new Vector3(
      0,
      Math.sin(inclination) * camDistRS,
      Math.cos(inclination) * camDistRS,
    );
    const camDir = camPosVec.clone().negate().normalize();
    const up = Math.abs(camDir.y) > 0.99 ? new Vector3(0, 0, -1) : new Vector3(0, 1, 0);
    const camRight = new Vector3().crossVectors(camDir, up).normalize();
    const camUp = new Vector3().crossVectors(camRight, camDir).normalize();

    this.material.uniforms['uCameraPos'].value.copy(camPosVec);
    this.material.uniforms['uCameraDir'].value.copy(camDir);
    this.material.uniforms['uCameraRight'].value.copy(camRight);
    this.material.uniforms['uCameraUp'].value.copy(camUp);

    // Update FOV to match main camera
    // uFov is tan(fov / 2)
    const fovRad = (mainCamera.fov * Math.PI) / 180;
    this.material.uniforms['uFov'].value = Math.tan(fovRad / 2);
    
    // Force re-render since camera moved
    this.cachedFrame = false;
  }

  /** Per-frame update: decay radial texture, re-render if needed. */
  render(renderer: WebGLRenderer): void {
    this.radialTexture.update();

    if (!this.radialTexture.hasActivity() && this.cachedFrame) {
      // Nothing changed — reuse the previous frame in the render target
      return;
    }

    renderer.setRenderTarget(this.renderTarget);
    renderer.render(this.quadScene, this.quadCamera);
    renderer.setRenderTarget(null);

    this.cachedFrame = true;
  }

  /** Update render target and resolution uniform when the canvas is resized. */
  resize(width: number, height: number): void {
    const halfW = Math.max(1, Math.floor(width / 2));
    const halfH = Math.max(1, Math.floor(height / 2));
    this.renderTarget.setSize(halfW, halfH);
    this.material.uniforms['uResolution'].value.set(halfW, halfH);
  }
}

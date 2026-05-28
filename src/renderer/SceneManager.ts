import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { LensingWarpShader } from './shaders/lensingWarpShader.ts';
import { RayTracer } from './RayTracer.ts';
import type { Theme } from '../theme/ThemeGenerator.ts';

export class SceneManager {
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly renderer: THREE.WebGLRenderer;
  readonly controls: OrbitControls;
  readonly composer: EffectComposer;
  readonly bloomPass: UnrealBloomPass;
  readonly lensingPass: ShaderPass;
  readonly rayTracer: RayTracer;

  private autoRotateStopped = false;

  constructor(container: HTMLElement, theme: Theme) {

    // Scene
    this.scene = new THREE.Scene();

    // Camera — angled view looking at origin
    this.camera = new THREE.PerspectiveCamera(
      60,
      window.innerWidth / window.innerHeight,
      0.1,
      20000
    );
    this.camera.position.set(0, 400, 1600);
    this.camera.lookAt(0, 0, 0);

    // Renderer
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setClearColor(0x000000, 1);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.95;
    container.appendChild(this.renderer.domElement);

    // Ray-tracer — created here so it can use the real renderer
    this.rayTracer = new RayTracer(this.renderer, theme);

    // Controls — orbit only, no pan
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enablePan = false;
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.05;
    this.controls.minDistance = 200;
    this.controls.maxDistance = 3000;
    this.controls.autoRotate = true;
    this.controls.autoRotateSpeed = 0.3;
    // Only allow right-click / middle-click for orbit
    this.controls.mouseButtons = {
      LEFT: null as unknown as THREE.MOUSE,
      MIDDLE: THREE.MOUSE.DOLLY,
      RIGHT: THREE.MOUSE.ROTATE,
    };
    // Touch: two-finger rotate, pinch zoom
    this.controls.touches = {
      ONE: null as unknown as THREE.TOUCH,
      TWO: THREE.TOUCH.DOLLY_ROTATE,
    };

    // Stop auto-rotate on first interaction
    const stopAutoRotate = () => {
      if (!this.autoRotateStopped) {
        this.controls.autoRotate = false;
        this.autoRotateStopped = true;
      }
    };
    this.renderer.domElement.addEventListener('pointerdown', (e) => {
      if (e.button === 2) stopAutoRotate();
    });
    this.renderer.domElement.addEventListener('wheel', stopAutoRotate);

    // Post-processing
    this.composer = new EffectComposer(this.renderer);
    const renderPass = new RenderPass(this.scene, this.camera);
    this.composer.addPass(renderPass);

    // Gravitational lensing + ray-trace compositing pass
    this.lensingPass = new ShaderPass(LensingWarpShader);
    this.lensingPass.uniforms['uCenter'].value = new THREE.Vector2(0.5, 0.5);
    this.lensingPass.uniforms['tRayTrace'].value = this.rayTracer.renderTarget.texture;
    this.composer.addPass(this.lensingPass);

    // Bloom
    const bloomResolution = new THREE.Vector2(
      window.innerWidth / 2,
      window.innerHeight / 2
    );
    this.bloomPass = new UnrealBloomPass(bloomResolution, 0.15, 0.5, 0.45);
    this.composer.addPass(this.bloomPass);

    // Resize handler
    window.addEventListener('resize', this.onResize);
  }

  private onResize = (): void => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.composer.setSize(w, h);
    this.bloomPass.resolution.set(w / 2, h / 2);
    this.rayTracer.resize(w, h);
  };

  /** Update lensing shader with black hole's projected screen position and warp strength */
  updateLensing(brightness: number): void {
    this.lensingPass.uniforms['uStrength'].value = 2.5; // Always warp, and make it stronger
    const dist = this.camera.position.length();
    this.lensingPass.uniforms['uRadius'].value = 240 / dist; // Increase shadow size
  }

  render(brightness: number = 0): void {
    this.controls.update();

    // 1. Ray-trace the BH layer first
    this.rayTracer.updateCamera(this.camera);
    this.rayTracer.render(this.renderer);

    // 2. Update ray-trace texture reference
    this.lensingPass.uniforms['tRayTrace'].value = this.rayTracer.renderTarget.texture;

    // 3. Project BH origin to screen space for warp center
    const bhScreen = new THREE.Vector3(0, 0, 0).project(this.camera);
    this.lensingPass.uniforms['uCenter'].value.set(
      (bhScreen.x + 1) / 2,
      (bhScreen.y + 1) / 2
    );

    // 4. Update warp strength
    this.updateLensing(brightness);

    // 5. EffectComposer renders: RenderPass(scene) → LensingWarpShader → Bloom
    this.composer.render();
  }
}

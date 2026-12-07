import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

/**
 * Post-processing stack:
 *   Render → Bloom → subtle chromatic aberration + vignette → Output (tone map)
 *
 * On low-end devices the whole stack is bypassed (straight render) which keeps
 * phones at a playable frame rate.
 */
export class PostFX {
  constructor(renderer, scene, camera, quality = 'high') {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.enabled = quality !== 'low';

    this._size = new THREE.Vector2(1, 1);

    this.composer = new EffectComposer(renderer);
    this.composer.setPixelRatio(renderer.getPixelRatio());

    this.renderPass = new RenderPass(scene, camera);
    this.composer.addPass(this.renderPass);

    this.bloom = new UnrealBloomPass(
      new THREE.Vector2(1024, 1024),
      quality === 'high' ? 0.95 : 0.7, // strength
      0.72, // radius
      0.22, // threshold — only neon/emissive parts bloom
    );
    this.composer.addPass(this.bloom);

    // Final grade: slight chromatic aberration, film grain and vignette.
    this.gradePass = new ShaderPass({
      uniforms: {
        tDiffuse: { value: null },
        uTime: { value: 0 },
        uAberration: { value: 0.0016 },
        uVignette: { value: 1.15 },
        uHurt: { value: 0 },
        uGrain: { value: 0.035 },
        uResolution: { value: new THREE.Vector2(1, 1) },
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
        uniform float uTime;
        uniform float uAberration;
        uniform float uVignette;
        uniform float uHurt;
        uniform float uGrain;
        uniform vec2 uResolution;
        varying vec2 vUv;

        float hash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
        }

        void main() {
          vec2 uv = vUv;
          vec2 dir = uv - 0.5;
          float dist = length(dir);

          // chromatic aberration grows away from centre
          vec2 offset = dir * uAberration * (0.4 + dist * 2.0);
          vec3 col;
          col.r = texture2D(tDiffuse, uv + offset).r;
          col.g = texture2D(tDiffuse, uv).g;
          col.b = texture2D(tDiffuse, uv - offset).b;

          // vignette
          float vig = smoothstep(0.95, 0.25, dist * uVignette);
          col *= mix(0.55, 1.0, vig);

          // damage flash toward red on the edges
          col.r += uHurt * smoothstep(0.15, 0.75, dist) * 0.55;
          col.gb *= 1.0 - uHurt * 0.35;

          // animated grain keeps flat areas from banding
          float grain = hash(uv * uResolution + uTime * 60.0) - 0.5;
          col += grain * uGrain;

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    this.composer.addPass(this.gradePass);

    this.outputPass = new OutputPass();
    this.composer.addPass(this.outputPass);
  }

  setSize(w, h) {
    this._size.set(w, h);
    this.composer.setSize(w, h);
    this.gradePass.uniforms.uResolution.value.set(w, h);
    this.bloom.setSize(w / 2, h / 2);
  }

  setQuality(quality) {
    this.enabled = quality !== 'low';
    this.bloom.strength = quality === 'high' ? 0.95 : 0.62;
    if (quality === 'low') this.bloom.strength = 0;
  }

  /** Pulse the bloom, e.g. on a boss phase change or ultimate. */
  flash(amount = 0.6) {
    const target = 0.95 + amount;
    this.bloom.strength = Math.min(2.6, this.bloom.strength + amount * 1.4);
    this._flashDecay = 1;
    this._flashTarget = target;
  }

  update(dt, time, hurt = 0) {
    const u = this.gradePass.uniforms;
    u.uTime.value = time;
    u.uHurt.value += (hurt - u.uHurt.value) * Math.min(1, dt * 8);

    if (this._flashDecay) {
      this._flashDecay = Math.max(0, this._flashDecay - dt * 2.2);
      this.bloom.strength += (0.95 - this.bloom.strength) * Math.min(1, dt * 5);
    }
  }

  render() {
    if (this.enabled) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
  }
}

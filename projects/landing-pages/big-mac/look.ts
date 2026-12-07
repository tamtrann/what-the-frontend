import * as THREE from 'three'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js'
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js'
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js'

/**
 * How the 3D burger is finished. `photo` is plain PBR. The other two admit it is a graphic:
 * `sticker` gives each piece a die-cut paper edge and prints its shadow in halftone dots;
 * `riso` prints the whole render as a two-ink halftone with slight misregistration;
 * `ink` draws a thin brown ink line around every piece and along the gaps, over flatter shading.
 */
export type Look = 'photo' | 'sticker' | 'riso' | 'ink'

export const LOOKS: Look[] = ['photo', 'sticker', 'riso', 'ink']

/**
 * A white paper edge drawn behind a piece by pushing its back faces outward along their normals.
 * `behind` pushes the edge back in depth (in clip space) so the piece always hides it where they
 * overlap: only the band outside the silhouette shows, never lines across the piece's own surface.
 */
export function outlineMaterial(width: number | { value: number }, color = '#FFFDF6', behind = 0) {
  const material = new THREE.MeshBasicMaterial({ color, side: THREE.BackSide })
  const uniform = typeof width === 'number' ? { value: width } : width
  material.onBeforeCompile = shader => {
    shader.uniforms.uOutline = uniform
    shader.vertexShader = 'uniform float uOutline;\n' + shader.vertexShader.replace('#include <project_vertex>', `
      vec4 mvPosition = modelViewMatrix * vec4( transformed, 1.0 );
      mvPosition.xyz += normalize( normalMatrix * normal ) * uOutline;
      gl_Position = projectionMatrix * mvPosition;
      gl_Position.z += ${behind.toFixed(5)} * gl_Position.w;`)
  }
  return material
}

/** Prints the floor shadow as a dot screen: darker shadow, bigger dots. */
export function halftoneShadow(material: THREE.ShadowMaterial, dot: { value: number }) {
  material.onBeforeCompile = shader => {
    shader.uniforms.uDot = dot
    shader.fragmentShader = 'uniform float uDot;\n' + shader.fragmentShader.replace(
      'gl_FragColor = vec4( color, opacity * ( 1.0 - getShadowMask() ) );', `
      float bmShade = clamp( 1.0 - getShadowMask(), 0.0, 1.0 );
      vec2 bmCell = mat2( 0.7071, -0.7071, 0.7071, 0.7071 ) * gl_FragCoord.xy / uDot;
      float bmRadius = sqrt( bmShade ) * 0.62;
      float bmInk = 1.0 - smoothstep( bmRadius - 0.07, bmRadius + 0.07, length( fract( bmCell ) - 0.5 ) );
      gl_FragColor = vec4( color, bmInk * opacity );`)
  }
}

const RISO = {
  uniforms: {
    tDiffuse: { value: null },
    uResolution: { value: new THREE.Vector2(1, 1) },
    uDot: { value: 6 },
    uScale: { value: 1 },
    uPaper: { value: new THREE.Color('#FFF3D6') },
    uKey: { value: new THREE.Color('#3A1C10') },
  },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform vec2 uResolution;
    uniform float uDot;
    uniform float uScale;
    uniform vec3 uPaper;
    uniform vec3 uKey;
    varying vec2 vUv;

    // Khronos PBR Neutral, so the printed colours match the plain render before the screen.
    vec3 neutral(vec3 color) {
      float x = min(color.r, min(color.g, color.b));
      float offset = x < 0.08 ? x - 6.25 * x * x : 0.04;
      color -= offset;
      float peak = max(color.r, max(color.g, color.b));
      if (peak < 0.76) return color;
      float d = 0.24;
      float newPeak = 1.0 - d * d / (peak + d - 0.76);
      color *= newPeak / peak;
      return mix(color, vec3(newPeak), 1.0 - 1.0 / (0.15 * (peak - newPeak) + 1.0));
    }
    vec3 display(vec4 texel) {
      vec3 c = texel.a > 0.0 ? texel.rgb / texel.a : vec3(0.0);
      return pow(clamp(neutral(c), 0.0, 1.0), vec3(1.0 / 2.2));
    }
    float screenDot(vec2 px, float angle, float cell, float coverage) {
      vec2 p = mat2(cos(angle), -sin(angle), sin(angle), cos(angle)) * px / cell;
      float radius = sqrt(clamp(coverage, 0.0, 1.0)) * 0.66;
      float aa = 1.2 / cell;
      return 1.0 - smoothstep(radius - aa, radius + aa, length(fract(p) - 0.5));
    }
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }

    void main() {
      vec4 texel = texture2D(tDiffuse, vUv);
      if (texel.a < 0.003) { gl_FragColor = vec4(0.0); return; }
      vec2 px = vUv * uResolution;
      float cell = uDot * uScale;
      vec3 colour = display(texel);
      float light = dot(colour, vec3(0.299, 0.587, 0.114));
      // Colour ink: a dot screen that keeps each piece's hue, over a pale tint of it.
      float inkA = screenDot(px, 0.26, cell, 1.0 - light * 0.8);
      vec3 printed = mix(mix(colour, uPaper, 0.5), colour * 0.95, inkA);
      // Key ink, slightly off register, builds the shadows and the edges.
      vec4 shifted = texture2D(tDiffuse, vUv + vec2(1.6, -1.1) * uScale / uResolution);
      float keyLight = dot(display(shifted), vec3(0.299, 0.587, 0.114));
      float inkK = screenDot(px + vec2(1.6, -1.1) * uScale, 0.785, cell * 0.85, (0.5 - keyLight) / 0.5) * step(0.003, shifted.a);
      printed = mix(printed, uKey, inkK * 0.8);
      printed *= 1.0 - (hash(floor(px / uScale)) - 0.5) * 0.07;
      gl_FragColor = vec4(printed * texel.a, texel.a);
    }`,
}

/** Renders the scene into a buffer and prints it through the riso screen. */
export function createRiso(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera) {
  const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 })
  const composer = new EffectComposer(renderer, target)
  composer.addPass(new RenderPass(scene, camera, undefined, new THREE.Color(0x000000), 0))
  const print = new ShaderPass(RISO)
  composer.addPass(print)
  return {
    setSize(width: number, height: number, pixelRatio: number) {
      composer.setPixelRatio(pixelRatio)
      composer.setSize(width, height)
      print.uniforms.uResolution.value.set(width * pixelRatio, height * pixelRatio)
      print.uniforms.uScale.value = pixelRatio
    },
    render() { composer.render() },
    dispose() { composer.dispose(); target.dispose(); print.dispose() },
  }
}

const INK = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    tDepth: { value: null as THREE.Texture | null },
    uResolution: { value: new THREE.Vector2(1, 1) },
    uScale: { value: 1 },
    uNear: { value: 0.02 },
    uFar: { value: 4 },
    // The same dark brown as the page type (--char), so the line reads as part of the layout.
    uInk: { value: new THREE.Color('#27160E') },
    uStrength: { value: 0.72 },
  },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
  fragmentShader: `
    #include <packing>
    uniform sampler2D tDiffuse;
    uniform sampler2D tDepth;
    uniform vec2 uResolution;
    uniform float uScale;
    uniform float uNear;
    uniform float uFar;
    uniform vec3 uInk;
    uniform float uStrength;
    varying vec2 vUv;

    vec3 neutral(vec3 color) {
      float x = min(color.r, min(color.g, color.b));
      float offset = x < 0.08 ? x - 6.25 * x * x : 0.04;
      color -= offset;
      float peak = max(color.r, max(color.g, color.b));
      if (peak < 0.76) return color;
      float d = 0.24;
      float newPeak = 1.0 - d * d / (peak + d - 0.76);
      color *= newPeak / peak;
      return mix(color, vec3(newPeak), 1.0 - 1.0 / (0.15 * (peak - newPeak) + 1.0));
    }
    float viewZ(vec2 uv) { return -perspectiveDepthToViewZ(texture2D(tDepth, uv).x, uNear, uFar); }
    float solid(vec2 uv) { return step(0.9, texture2D(tDiffuse, uv).a); }

    void main() {
      vec4 texel = texture2D(tDiffuse, vUv);
      vec2 offset = vec2(uScale * 0.9) / uResolution;
      // Silhouettes: where an opaque piece meets the background (soft shadows are ignored).
      float a = solid(vUv);
      float outline = clamp(abs(solid(vUv - vec2(offset.x, 0.0)) - solid(vUv + vec2(offset.x, 0.0)))
        + abs(solid(vUv - vec2(0.0, offset.y)) - solid(vUv + vec2(0.0, offset.y))), 0.0, 1.0);
      // Creases: a jump in depth between neighbouring pixels, such as a layer edge in front of the gap behind it.
      float z = viewZ(vUv);
      float jump = max(max(abs(viewZ(vUv - vec2(offset.x, 0.0)) - z), abs(viewZ(vUv + vec2(offset.x, 0.0)) - z)),
                       max(abs(viewZ(vUv - vec2(0.0, offset.y)) - z), abs(viewZ(vUv + vec2(0.0, offset.y)) - z)));
      float crease = smoothstep(0.012, 0.03, jump / max(z, 0.05)) * a;
      float ink = clamp(max(outline, crease), 0.0, 1.0);

      vec3 colour = texel.a > 0.0 ? texel.rgb / texel.a : vec3(0.0);
      colour = pow(clamp(neutral(colour), 0.0, 1.0), vec3(1.0 / 2.2));
      // Flatter, illustrated shading: pull light toward three tones, keep each piece's colour.
      float light = dot(colour, vec3(0.299, 0.587, 0.114));
      float band = floor(light * 3.0 + 0.5) / 3.0;
      colour = mix(colour, clamp(colour * (band / max(light, 0.05)), 0.0, 1.0), 0.35 * a);
      colour = mix(colour, uInk, ink * uStrength);
      float alpha = max(texel.a, ink * uStrength);
      gl_FragColor = vec4(colour * alpha, alpha);
    }`,
}

/** Renders colour and depth into a buffer, then inks the silhouettes and creases on screen. */
export function createInk(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
  const depth = new THREE.DepthTexture(1, 1)
  const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthTexture: depth })
  const material = new THREE.ShaderMaterial({ ...INK, depthTest: false, depthWrite: false, blending: THREE.NoBlending })
  material.uniforms.tDiffuse.value = target.texture
  material.uniforms.tDepth.value = depth
  const quad = new FullScreenQuad(material)
  return {
    setSize(width: number, height: number, pixelRatio: number) {
      target.setSize(Math.round(width * pixelRatio), Math.round(height * pixelRatio))
      material.uniforms.uResolution.value.set(width * pixelRatio, height * pixelRatio)
      material.uniforms.uScale.value = pixelRatio
    },
    render() {
      material.uniforms.uNear.value = camera.near
      material.uniforms.uFar.value = camera.far
      renderer.setRenderTarget(target)
      renderer.clear()
      renderer.render(scene, camera)
      renderer.setRenderTarget(null)
      renderer.clear()
      quad.render(renderer)
    },
    dispose() { target.dispose(); depth.dispose(); material.dispose(); quad.dispose() },
  }
}

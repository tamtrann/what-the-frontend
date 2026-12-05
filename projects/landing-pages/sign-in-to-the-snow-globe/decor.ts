// Page decorations around the globe, drawn by the same renderer with their own fixed camera, so they stay put
// while the globe's camera moves:
// - back: an aurora that rises with twilight behind everything;
// - front: a pine garland across the top of the page with a string of bulbs (a chase on sign-in) and baubles
//   hanging on ribbons (they sway, and swing harder when the globe rocks), and page snowfall.

import * as THREE from 'three'

const rad = THREE.MathUtils.degToRad
const clamp01 = (x: number) => Math.min(1, Math.max(0, x))

function mulberry32(seed: number) {
  return () => {
    seed |= 0
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const auroraVertex = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`
const auroraFragment = /* glsl */ `
uniform float uTime;
uniform float uAmount;
uniform vec3 uMint;
uniform vec3 uViolet;
varying vec2 vUv;
float hash(float n) { return fract(sin(n) * 43758.5453); }
float noise(float x) { float i = floor(x); float f = fract(x); return mix(hash(i), hash(i + 1.0), f * f * (3.0 - 2.0 * f)); }
void main() {
  // Curtains: a wavy band across the upper page with vertical streaks, fading toward its edges.
  float x = vUv.x;
  float wave = 0.64 + 0.08 * sin(x * 5.0 + uTime * 0.25) + 0.05 * sin(x * 11.0 - uTime * 0.4);
  float band = smoothstep(0.24, 0.0, abs(vUv.y - wave)) * smoothstep(0.0, 0.2, vUv.y - wave + 0.24);
  float streak = 0.55 + 0.45 * noise(x * 60.0 + uTime * 0.6);
  vec3 color = mix(uMint, uViolet, smoothstep(0.35, 0.85, x + 0.15 * sin(uTime * 0.2)));
  float alpha = band * streak * uAmount * 0.78;
  gl_FragColor = vec4(color, alpha);
  #include <colorspace_fragment>
}
`

export type DecorView = { twilight: number; garland: number; rock: number; layout: 'desktop' | 'phone' }

export class Decor {
  readonly back = new THREE.Scene()
  readonly front = new THREE.Scene()
  readonly camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50)
  private aurora: THREE.ShaderMaterial
  private garland = new THREE.Group()
  private bulbHalos: THREE.Sprite[] = []
  private bulbMats: THREE.MeshStandardMaterial[] = []
  private baubles: { pivot: THREE.Object3D; phase: number; amp: number }[] = []
  private flakes: THREE.InstancedMesh
  private flakeData: { x: number; y0: number; z: number; size: number; speed: number; phase: number }[] = []
  private owned: { dispose(): void }[] = []
  private halfW = 1
  private halfH = 1
  private layout: 'desktop' | 'phone' = 'desktop'
  private built = ''

  constructor(env: THREE.Texture, private glow: THREE.Texture, phone: boolean) {
    this.camera.position.set(0, 0, 10)
    // Aurora: a full-screen quad behind the globe.
    this.aurora = new THREE.ShaderMaterial({
      vertexShader: auroraVertex,
      fragmentShader: auroraFragment,
      uniforms: { uTime: { value: 0 }, uAmount: { value: 0 }, uMint: { value: new THREE.Color('#8FDCC2') }, uViolet: { value: new THREE.Color('#B7A4F2') } },
      transparent: true,
      depthWrite: false,
      depthTest: false,
    })
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.aurora)
    quad.frustumCulled = false
    this.back.add(quad)
    this.owned.push(quad.geometry, this.aurora)

    // Front light: the same studio feel as the globe.
    this.front.environment = env
    this.front.environmentIntensity = 0.6
    this.front.add(new THREE.HemisphereLight('#EEF2F5', '#E6DCCB', 1.0))
    const key = new THREE.DirectionalLight('#FFF6EA', 1.7)
    key.position.set(-4, 5, 6)
    this.front.add(key)
    this.front.add(this.garland)

    // Page snowfall.
    const count = phone ? 60 : 130
    const geo = new THREE.IcosahedronGeometry(1, 1)
    const mat = new THREE.MeshStandardMaterial({ color: '#FFFFFF', roughness: 0.55, metalness: 0 })
    this.flakes = new THREE.InstancedMesh(geo, mat, count)
    this.flakes.frustumCulled = false
    this.owned.push(geo, mat)
    const rnd = mulberry32(77)
    for (let i = 0; i < count; i++) {
      this.flakeData.push({ x: rnd() * 2 - 1, y0: rnd(), z: -1 + rnd() * 2, size: 0.018 + rnd() * 0.022, speed: 0.04 + rnd() * 0.05, phase: rnd() * Math.PI * 2 })
    }
    this.front.add(this.flakes)
  }

  setSize(width: number, height: number, layout: 'desktop' | 'phone') {
    this.camera.aspect = width / height
    this.camera.updateProjectionMatrix()
    this.halfH = 10 * Math.tan(rad(15))
    this.halfW = this.halfH * this.camera.aspect
    this.layout = layout
    const key = `${layout}:${Math.round(this.halfW * 100)}`
    if (key !== this.built) this.buildGarland()
    this.built = key
  }

  /** Pixels to world units at the garland's depth. */
  private px(height: number) {
    return (2 * this.halfH) / height
  }

  private buildGarland() {
    for (const o of [...this.garland.children]) {
      this.garland.remove(o)
      o.traverse(n => {
        const m = n as THREE.Mesh
        if (m.isMesh || (n as THREE.Sprite).isSprite) {
          m.geometry?.dispose()
        }
      })
    }
    this.bulbHalos = []
    this.bulbMats.forEach(m => m.dispose())
    this.bulbMats = []
    this.baubles = []
    const phone = this.layout === 'phone'
    const W = this.halfW
    const top = this.halfH + 0.05
    // Hooks along the top edge, clear of the wordmark and the help link.
    const hookX = (phone ? [0.06, 0.5, 0.94] : [0.2, 0.42, 0.64, 0.86]).map(f => -W + 2 * W * f)
    const sag = phone ? 0.3 : 0.5
    const rnd = mulberry32(5)
    const pine = new THREE.MeshStandardMaterial({ color: '#2E6A55', roughness: 0.62, metalness: 0 })
    const pineLight = new THREE.MeshStandardMaterial({ color: '#3F7F68', roughness: 0.62, metalness: 0 })
    const lump = new THREE.IcosahedronGeometry(1, 1)
    this.owned.push(pine, pineLight, lump)
    const lumps: THREE.Matrix4[] = []
    const lumpsLight: THREE.Matrix4[] = []
    const bulbs: THREE.Vector3[] = []
    for (let s = 0; s < hookX.length - 1; s++) {
      const a = hookX[s]
      const b = hookX[s + 1]
      const n = phone ? 34 : 44
      for (let k = 0; k <= n; k++) {
        const t = k / n
        const x = a + (b - a) * t
        const y = top - sag * Math.sin(Math.PI * t) - 0.04
        for (let j = 0; j < 2; j++) {
          const p = new THREE.Vector3(x + (rnd() - 0.5) * 0.05, y + (rnd() - 0.5) * 0.06, (rnd() - 0.5) * 0.06)
          const r = 0.05 + rnd() * 0.035
          const m = new THREE.Matrix4().compose(p, new THREE.Quaternion().setFromEuler(new THREE.Euler(rnd() * 3, rnd() * 3, rnd() * 3)), new THREE.Vector3(r, r * 0.8, r))
          ;(rnd() < 0.3 ? lumpsLight : lumps).push(m)
        }
        if (k % 6 === 3) bulbs.push(new THREE.Vector3(x, y - 0.07, 0.06))
      }
    }
    for (const [list, mat] of [[lumps, pine], [lumpsLight, pineLight]] as const) {
      const im = new THREE.InstancedMesh(lump, mat, list.length)
      list.forEach((m, i) => im.setMatrixAt(i, m))
      this.garland.add(im)
    }
    // Bulbs: gold, cranberry and ice in turn, each with a halo for the chase.
    const colors = ['#F1B646', '#C2343F', '#BCD0DE']
    const glows = ['#FFD27A', '#FF7A7A', '#CFE6FF']
    const bulbGeo = new THREE.SphereGeometry(0.035, 12, 8)
    this.owned.push(bulbGeo)
    bulbs.forEach((p, i) => {
      const m = new THREE.MeshStandardMaterial({ color: colors[i % 3], roughness: 0.3, emissive: glows[i % 3], emissiveIntensity: 0 })
      this.bulbMats.push(m)
      const mesh = new THREE.Mesh(bulbGeo, m)
      mesh.position.copy(p)
      mesh.scale.set(1, 1.3, 1)
      this.garland.add(mesh)
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glow, color: glows[i % 3], blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 }))
      halo.position.copy(p)
      halo.scale.setScalar(0.3)
      this.bulbHalos.push(halo)
      this.garland.add(halo)
    })
    // Baubles on ribbons from the hooks (and mid-swag on desktop).
    const hangs = phone
      ? [{ x: hookX[1], len: 0.55, r: 0.15, color: '#C2343F' }]
      : [
        { x: hookX[1], len: 0.7, r: 0.15, color: '#C2343F' },
        { x: (hookX[1] + hookX[2]) / 2, len: 1.05, r: 0.12, color: '#F1B646' },
        { x: hookX[2], len: 0.55, r: 0.17, color: '#BCD0DE' },
        { x: hookX[3], len: 0.85, r: 0.13, color: '#2E6A55' },
      ]
    const ballGeo = new THREE.SphereGeometry(1, 32, 16)
    const capGeo = new THREE.CylinderGeometry(0.3, 0.34, 0.35, 16)
    const ribbonGeo = new THREE.CylinderGeometry(0.008, 0.008, 1, 6)
    const gold = new THREE.MeshStandardMaterial({ color: '#F1B646', roughness: 0.3, metalness: 0.4 })
    const ribbon = new THREE.MeshStandardMaterial({ color: '#C2343F', roughness: 0.6 })
    this.owned.push(ballGeo, capGeo, ribbonGeo, gold, ribbon)
    hangs.forEach((h, i) => {
      const pivot = new THREE.Object3D()
      pivot.position.set(h.x, top - 0.02, -0.05)
      const string = new THREE.Mesh(ribbonGeo, ribbon)
      string.scale.y = h.len
      string.position.y = -h.len / 2
      const mat = new THREE.MeshPhysicalMaterial({ color: h.color, roughness: 0.28, metalness: 0.15, clearcoat: 0.6, clearcoatRoughness: 0.25 })
      this.owned.push(mat)
      const ball = new THREE.Mesh(ballGeo, mat)
      ball.scale.setScalar(h.r)
      ball.position.y = -h.len - h.r * 0.95
      const cap = new THREE.Mesh(capGeo, gold)
      cap.scale.setScalar(h.r)
      cap.position.y = -h.len
      pivot.add(string, cap, ball)
      this.garland.add(pivot)
      this.baubles.push({ pivot, phase: i * 1.7, amp: 0.05 + 0.02 * (i % 2) })
    })
  }

  setLayers(garland: boolean, snowfall: boolean) {
    this.garland.visible = garland
    this.flakes.visible = snowfall
  }

  update(time: number, v: DecorView, height: number) {
    this.aurora.uniforms.uTime.value = time
    this.aurora.uniforms.uAmount.value = clamp01(v.twilight)
    // Garland chase: the bulbs light left to right, then twinkle; idle they glow faintly.
    const n = this.bulbMats.length
    this.bulbMats.forEach((m, i) => {
      const on = clamp01((v.garland * (n + 4) - i) / 4)
      const twinkle = 0.8 + 0.2 * Math.sin(time * 3 + i * 1.3)
      const level = 0.18 + 0.82 * on
      m.emissiveIntensity = 2.2 * level * twinkle
      ;(this.bulbHalos[i].material as THREE.SpriteMaterial).opacity = (0.12 + 0.6 * on) * twinkle
    })
    // Baubles sway; the globe's rock swings them harder.
    for (const b of this.baubles) {
      b.pivot.rotation.z = b.amp * Math.sin(time * 1.3 + b.phase) + rad(v.rock) * 1.6
    }
    // Page snowfall across the whole canvas.
    const m = new THREE.Matrix4()
    const q = new THREE.Quaternion()
    const s = new THREE.Vector3()
    const p = new THREE.Vector3()
    const span = 2 * this.halfH + 0.4
    const unit = this.px(height) * 600
    this.flakeData.forEach((f, i) => {
      const y = this.halfH + 0.2 - ((((f.y0 * span + f.speed * time * unit) % span) + span) % span)
      p.set(f.x * this.halfW + Math.sin(time * 0.7 + f.phase) * 0.08, y, f.z)
      q.setFromAxisAngle(new THREE.Vector3(0, 0, 1), f.phase + time * 0.3)
      s.set(f.size, f.size * 0.6, f.size)
      m.compose(p, q, s)
      this.flakes.setMatrixAt(i, m)
    })
    this.flakes.instanceMatrix.needsUpdate = true
  }

  dispose() {
    this.owned.forEach(o => o.dispose())
    this.bulbMats.forEach(m => m.dispose())
    this.bulbHalos.forEach(h => h.material.dispose())
  }
}

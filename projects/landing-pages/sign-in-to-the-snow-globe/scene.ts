// The globe scene: the soft diorama rig (studio environment, a sky fill, one warm key with soft shadows) over
// the clay village from village.glb, the glass shell and the snow. One view state drives everything: the
// camera pose (opening to reveal), the lights, the door, twilight, the globe's rock and the snow swirl.
// The snowman's head follows an aim through a fixed-step spring, so takes are deterministic.

import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import meta from './assets/village.json'
import { asset } from './assets'
import { createGlass, type Glass } from './glass'
import { createSnow, type Snow } from './snow'
import { Decor } from './decor'
import { THEME } from './theme'
import { createTable } from './table'

export type Tier = 'full' | 'phone'
export type Layout = 'desktop' | 'phone'

export function pickTier(): Tier {
  const forced = new URLSearchParams(location.search).get('tier')
  if (forced === 'full' || forced === 'phone') return forced
  const coarse = window.matchMedia('(pointer: coarse)').matches
  return coarse || Math.min(window.innerWidth, window.innerHeight) < 600 ? 'phone' : 'full'
}

const PAL = meta.palette as Record<string, string>
const STUDIO_SKY = '#EEF2F5'
const clamp01 = (x: number) => Math.min(1, Math.max(0, x))
const rad = THREE.MathUtils.degToRad
const v3 = (p: number[]) => new THREE.Vector3(p[0], p[1], p[2])
/** Base radius at the floor: the globe rocks about this edge. */
const BASE_EDGE = 1.12

/** Neutral tone mapping, inverted, so the canvas matches the CSS page colour (see threejs-lookdev). */
function neutral([r, g, b]: number[]): number[] {
  const start = 0.76
  const x = Math.min(r, g, b)
  const offset = x < 0.08 ? x - 6.25 * x * x : 0.04
  let c = [r - offset, g - offset, b - offset]
  const peak = Math.max(...c)
  if (peak < start) return c
  const d = 1 - start
  const newPeak = 1 - (d * d) / (peak + d - start)
  c = c.map(v => (v * newPeak) / peak)
  const mix = 1 - 1 / (0.15 * (peak - newPeak) + 1)
  return c.map(v => v + (newPeak - v) * mix)
}
function compensated(css: string, exposure: number) {
  const target = new THREE.Color(css)
  const want = [target.r, target.g, target.b]
  let guess = [...want]
  for (let i = 0; i < 40; i++) {
    const got = neutral(guess.map(v => v * exposure))
    guess = guess.map((v, k) => Math.max(0, v + (want[k] - got[k])))
  }
  return new THREE.Color(guess[0], guess[1], guess[2])
}

/** A Blender XYZ Euler (degrees, Z-up) as a three.js quaternion (Y-up): axes map (x, y, z) to (x, -z, y). */
function blenderEuler(rx: number, ry: number, rz: number) {
  const qx = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), rad(rx))
  const qy = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, -1), rad(ry))
  const qz = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rad(rz))
  return qz.multiply(qy).multiply(qx)
}

/** A soft round glow for the bulb and star halos. */
function glowTexture() {
  const c = document.createElement('canvas')
  c.width = c.height = 64
  const g = c.getContext('2d')!
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32)
  grad.addColorStop(0, 'rgba(255,255,255,1)')
  grad.addColorStop(0.25, 'rgba(255,255,255,0.55)')
  grad.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = grad
  g.fillRect(0, 0, 64, 64)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

/** fit: half-width and half-height (world units) the camera keeps inside the free area of the canvas. */
type Pose = { target: THREE.Vector3; elevation: number; heading: number; fov: number; fit: [number, number] }
/** CSS px of the canvas covered by the page UI; the scene is framed in what is left. */
export type Insets = { left: number; right: number; top: number; bottom: number }

/**
 * The snowman, mirroring pose_snowman in build.py. yaw and pitch in degrees (yaw follows the caret, pitch
 * positive looks down), shake an extra head yaw for "no", hat, peek and wave from 0 to 1, swing the waving
 * arm's sway in degrees.
 */
export type Rig = { yaw: number; pitch: number; shake: number; hat: number; peek: number; wave: number; swing: number }
/** Where the head is aiming; a spring carries it there. omega in rad/s, zeta the damping ratio. */
export type Aim = { yaw: number; pitch: number; omega: number; zeta: number }

/**
 * Decoration layers, each on by default. The build-up switches them on one by one as their code is typed:
 * train (the loco, wagon and track), trim (base garland, lamp posts, reindeer, eave lights, icicles, smoke),
 * floor (gifts and canes on the page), garland (the page garland and baubles), snowfall (page snow).
 */
export type Layers = { train: boolean; trim: boolean; floor: boolean; garland: boolean; snowfall: boolean }

export type View = {
  /** Camera: 0 the opening pose, 1 the reveal just outside the glass. */
  push: number
  /** Windows, cabin interior, lamp and the door spill, from 0 (off) to 1 (lit). */
  lit: number
  /** The tree's lighting wave, bottom to top, from 0 to 1. */
  bulbs: number
  /** The star's flare, 0 to 1 (overshoots allowed). */
  star: number
  /** Page and light from the high-key studio (0) to twilight (1). */
  twilight: number
  /** Door swing, 0 closed to 1 open (-105 degrees). */
  door: number
  /** Flakes land on the snow from 0 to 1. */
  settle: number
  /** Globe roll in degrees about the base edge it tips onto. */
  rock: number
  /** Snow swirl energy, 0 to 1. */
  swirl: number
  /** Phone keyboard open: the camera closes in on the snowman's head and hat, 0 to 1. */
  close: number
  /** The cabin's eave lights, a chase from 0 to 1. */
  eave: number
  /** The page garland's bulbs, a chase left to right from 0 to 1 (idle they glow faintly). */
  garland: number
  /** The sparkle burst from the door, 0 to 1 (its whole life). */
  sparkle: number
}

const PART: Record<string, { color: string; rough: number; emissive?: string; glow?: number }> = {
  Walnut: { color: PAL.Walnut, rough: 0.5 },
  Log: { color: PAL.Log, rough: 0.6 },
  Snow: { color: PAL.Snow, rough: 0.62 },
  Pine: { color: PAL.Pine, rough: 0.58 },
  PineLight: { color: PAL.PineLight, rough: 0.58 },
  Cranberry: { color: PAL.Cranberry, rough: 0.6 },
  Gold: { color: PAL.Gold, rough: 0.42 },
  Ink: { color: PAL.Ink, rough: 0.4 },
  Carrot: { color: PAL.Carrot, rough: 0.5 },
  Lip: { color: PAL.Ice, rough: 0.2 },
  Pane: { color: PAL.Pane, rough: 0.25, emissive: PAL.Lamp, glow: 2.2 },
  Interior: { color: PAL.Interior, rough: 0.7, emissive: PAL.Lamp, glow: 1.1 },
  BulbGold: { color: PAL.Gold, rough: 0.3, emissive: PAL.Gold, glow: 2.6 },
  BulbRed: { color: PAL.Cranberry, rough: 0.3, emissive: '#FF6A6A', glow: 2.4 },
  Star: { color: PAL.Gold, rough: 0.35, emissive: PAL.Lamp, glow: 2.4 },
  Ice: { color: '#D9E7F0', rough: 0.18 },
  Deer: { color: '#A9784F', rough: 0.6 },
  EaveBulb: { color: '#FFE7A8', rough: 0.3, emissive: '#FFD98A', glow: 2.6 },
  Lantern: { color: PAL.Lamp, rough: 0.3, emissive: PAL.Lamp, glow: 2.4 },
  Headlamp: { color: PAL.Lamp, rough: 0.3, emissive: PAL.Lamp, glow: 2.4 },
}
type Driver = 'lit' | 'bulbs' | 'star' | 'eave'
/** Which view value lights each emissive part. */
const DRIVER: Record<string, Driver> = { Pane: 'lit', Interior: 'lit', BulbGold: 'bulbs', BulbRed: 'bulbs', Star: 'star', EaveBulb: 'eave', Lantern: 'lit', Headlamp: 'lit' }
/** The toy train: angular speed in rad/s around the track, and the wagon's gap behind the loco. */
const TRAIN = { speed: 0.32, gap: 0.19 }

export class GlobeScene {
  readonly renderer: THREE.WebGLRenderer
  readonly scene = new THREE.Scene()
  readonly camera = new THREE.PerspectiveCamera(28, 1, 0.05, 60)
  readonly tier: Tier
  readonly ready: Promise<void>
  /** Everything that rocks: the village, the glass, the snow and the cabin lights. */
  private globe = new THREE.Group()
  private exposure = 1.0
  private pageColor: THREE.Color
  private twilightColor: THREE.Color
  private hemi: THREE.HemisphereLight
  private key: THREE.DirectionalLight
  private spill: THREE.SpotLight
  private lamp: THREE.PointLight
  private glass: Glass
  private snow: Snow
  private glowing: { mat: THREE.MeshStandardMaterial; glow: number; by: Driver }[] = []
  private eaveHalos: THREE.Sprite[] = []
  private lanternHalos: THREE.Sprite[] = []
  private sparkles: { sprite: THREE.Sprite; dir: THREE.Vector3 }[] = []
  private sparkleOrigin = new THREE.Vector3()
  private smoke: THREE.InstancedMesh | null = null
  private smokeOrigin = new THREE.Vector3()
  private trainPhase = 2.2
  /** The head and hat at rest (unrocked), the close pose's target, so the camera never follows the rock. */
  private headRest = new THREE.Vector3(-0.26, 1.15, 0.26)
  private decor: Decor
  private clear = new THREE.Color()
  private glowTex = glowTexture()
  private halos: THREE.Sprite[] = []
  private starHalo: THREE.Sprite | null = null
  private nodes: Record<string, THREE.Object3D> = {}
  private owned: { dispose(): void }[] = []
  private width = 1
  private height = 1
  private insets: Insets = { left: 0, right: 0, top: 0, bottom: 0 }
  private last = -1
  private swirlPhase = 0
  private spring = { yaw: 0, yawV: 0, pitch: 0, pitchV: 0 }
  layout: Layout = 'desktop'
  view: View = { push: 0, lit: 0, bulbs: 0, star: 0, twilight: 0, door: 0, settle: 0, rock: 0, swirl: 0, close: 0, eave: 0, garland: 0, sparkle: 0 }
  rig: Rig = { yaw: 0, pitch: 0, shake: 0, hat: 0, peek: 0, wave: 0, swing: 0 }
  aim: Aim = { yaw: 0, pitch: 0, omega: 14, zeta: 0.7 }

  constructor(canvas: HTMLCanvasElement, pixelRatio?: number) {
    this.tier = pickTier()
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
    renderer.setPixelRatio(pixelRatio ?? Math.min(window.devicePixelRatio, this.tier === 'full' ? 2 : 1.5))
    renderer.outputColorSpace = THREE.SRGBColorSpace
    renderer.toneMapping = THREE.NeutralToneMapping
    renderer.toneMappingExposure = this.exposure
    renderer.info.autoReset = false
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.VSMShadowMap
    this.renderer = renderer

    this.pageColor = compensated(THEME.page, this.exposure)
    this.twilightColor = compensated(THEME.dusk, this.exposure)
    // The page colour is the clear colour: the aurora layer draws over it, then the globe, then the decor.
    renderer.autoClear = false
    this.clear.copy(this.pageColor)

    const pmrem = new THREE.PMREMGenerator(renderer)
    const room = new RoomEnvironment()
    const env = pmrem.fromScene(room, 0.04).texture
    this.scene.environment = env
    this.scene.environmentIntensity = 0.6
    this.owned.push(env)
    room.dispose()
    pmrem.dispose()
    this.decor = new Decor(env, this.glowTex, this.tier === 'phone')
    this.owned.push(this.decor, this.glowTex)

    // The studio light stays pale whatever the page colour, so a dark page never darkens the clay.
    this.hemi = new THREE.HemisphereLight(new THREE.Color(STUDIO_SKY), new THREE.Color('#E6DCCB'), 0.9)
    this.scene.add(this.hemi)
    // The key comes from the front left, as in the Cycles rig (Blender (-5, -2.6, 4.4)).
    const key = new THREE.DirectionalLight(0xfff6ea, 1.9)
    key.position.set(-5, 4.4, 2.6)
    key.target.position.set(0, 1, 0)
    key.castShadow = true
    const size = this.tier === 'full' ? 2048 : 1024
    key.shadow.mapSize.set(size, size)
    key.shadow.radius = 14
    key.shadow.blurSamples = 16
    key.shadow.bias = -0.0004
    key.shadow.normalBias = 0.006
    const sc = key.shadow.camera
    sc.left = sc.bottom = -2.3
    sc.right = sc.top = 2.3
    sc.near = 2
    sc.far = 12
    this.key = key
    this.scene.add(key, key.target)

    // The globe stands on a round oak tabletop with a felt mat, which takes its shadow (it does not rock).
    const table = createTable()
    this.owned.push(table)
    this.scene.add(table.group)
    this.scene.add(this.globe)

    // Warm light from the cabin: a lamp inside and a spill out of the door onto the snow.
    this.lamp = new THREE.PointLight(PAL.Lamp, 0, 0.5, 2)
    this.spill = new THREE.SpotLight(PAL.Lamp, 0, 0.9, rad(38), 0.9, 1.6)
    this.globe.add(this.lamp, this.spill, this.spill.target)

    const dome = meta.dome
    this.glass = createGlass(v3(dome.centre), dome.radius, dome.baseTop)
    this.owned.push(this.glass)
    this.globe.add(this.glass.group)
    this.snow = createSnow(v3(dome.centre), dome.radius, dome.snow, this.tier === 'full' ? 260 : 170, PAL.Snow)
    this.snow.mesh.renderOrder = 2
    this.owned.push(this.snow)
    this.globe.add(this.snow.mesh)

    this.ready = this.loadVillage().then(async () => {
      this.apply()
      this.snow.update(0, 0, 0, 0)
      await renderer.compileAsync(this.scene, this.camera)
    })
  }

  private async loadVillage() {
    const loader = new GLTFLoader()
    loader.setMeshoptDecoder(MeshoptDecoder)
    const gltf = await loader.loadAsync(asset('village.glb'))
    const flat = this.tier === 'phone'
    const cache = new Map<string, THREE.MeshStandardMaterial>()
    gltf.scene.traverse(o => {
      this.nodes[o.name] = o
      const mesh = o as THREE.Mesh
      if (!mesh.isMesh) return
      const src = mesh.material as THREE.Material
      const name = src.name.replace(/\.\d+$/, '')
      const hasAo = !!mesh.geometry.getAttribute('color')
      const id = name + (hasAo ? ':ao' : '')
      let m = cache.get(id)
      if (!m) {
        const spec = PART[name] ?? { color: '#cccccc', rough: 0.6 }
        m = new THREE.MeshStandardMaterial({ name, color: spec.color, roughness: spec.rough, metalness: 0, vertexColors: hasAo, flatShading: flat })
        if (spec.emissive) {
          m.emissive = new THREE.Color(spec.emissive)
          m.emissiveIntensity = 0
          this.glowing.push({ mat: m, glow: spec.glow ?? 1, by: DRIVER[name] ?? 'lit' })
        }
        cache.set(id, m)
        this.owned.push(m)
      }
      mesh.material = m
      // Emissive parts and the thin lip neither cast nor need shadows.
      mesh.castShadow = !PART[name]?.emissive && name !== 'Lip'
      mesh.receiveShadow = true
    })
    this.globe.add(gltf.scene)
    gltf.scene.updateMatrixWorld(true)
    this.nodes.Head?.getWorldPosition(this.headRest).add(new THREE.Vector3(0, 0.1, 0))
    // The lamp sits inside the cabin; the spill leaves through the door along the cabin's front.
    this.lamp.position.copy(v3(meta.lamp))
    const door = this.nodes.Door
    const cabin = this.nodes.Cabin
    const front = new THREE.Vector3(0, 0, 1).applyQuaternion(cabin.getWorldQuaternion(new THREE.Quaternion()))
    const doorPos = door.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0.06, 0.12, 0).applyQuaternion(cabin.quaternion))
    this.spill.position.copy(doorPos).addScaledVector(front, -0.04)
    this.spill.target.position.copy(doorPos).addScaledVector(front, 0.5).setY(meta.dome.snow - 0.05)

    // Halos: one additive glow per bulb, in the lighting wave's order (bottom to top), and a star flare.
    const tex = this.glowTex
    const tree = this.nodes.Tree
    meta.bulbs.forEach((b, i) => {
      const mat = new THREE.SpriteMaterial({ map: tex, color: i % 2 === 0 ? '#FFD27A' : '#FF8A80', blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 })
      const s = new THREE.Sprite(mat)
      s.position.copy(tree.localToWorld(v3(b)))
      s.scale.setScalar(0.085)
      s.renderOrder = 4
      this.owned.push(mat)
      this.halos.push(s)
      this.globe.add(s)
    })
    const star = this.nodes.Star
    const starMat = new THREE.SpriteMaterial({ map: tex, color: '#FFE3A3', blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 })
    this.starHalo = new THREE.Sprite(starMat)
    this.starHalo.position.copy(star.getWorldPosition(new THREE.Vector3()))
    this.starHalo.renderOrder = 4
    this.owned.push(starMat)
    this.globe.add(this.starHalo)

    // The props on the page floor stay put when the globe rocks.
    if (this.nodes.Floor) this.scene.attach(this.nodes.Floor)
    for (const [name, node] of Object.entries(this.nodes)) {
      if (name.startsWith('Track_')) this.layerNodes.train.push(node)
      if (name.startsWith('Trim_')) this.layerNodes.trim.push(node)
    }
    for (const n of [this.nodes.Loco, this.nodes.Wagon]) if (n) this.layerNodes.train.push(n)
    if (this.nodes.Floor) this.layerNodes.floor.push(this.nodes.Floor)

    const halo = (p: THREE.Vector3, color: string, size: number) => {
      const mat = new THREE.SpriteMaterial({ map: tex, color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 })
      const s = new THREE.Sprite(mat)
      s.position.copy(p)
      s.scale.setScalar(size)
      s.renderOrder = 4
      this.owned.push(mat)
      return s
    }
    // Eave lights and the lamp-post lanterns.
    for (const p of meta.eave) {
      const s = halo(v3(p), '#FFD98A', 0.07)
      this.eaveHalos.push(s)
      this.globe.add(s)
    }
    for (const p of meta.lanterns) {
      const s = halo(v3(p), '#FFC977', 0.16)
      this.lanternHalos.push(s)
      this.globe.add(s)
    }
    // The loco's headlamp rides with it (Blender local (0.082, 0, 0.098) is three.js (0.082, 0.098, 0)).
    const head = halo(new THREE.Vector3(0.082, 0.098, 0), '#FFD27A', 0.09)
    this.lanternHalos.push(head)
    this.nodes.Loco?.add(head)

    // Sparkles: a seeded burst out of the door when it opens.
    const rnd = (() => { let s = 99; return () => ((s = (s * 16807) % 2147483647) / 2147483647) })()
    this.sparkleOrigin.copy(doorPos).addScaledVector(front, 0.05)
    for (let i = 0; i < 28; i++) {
      const dir = new THREE.Vector3(rnd() * 2 - 1, 0.6 + rnd() * 1.1, rnd() * 2 - 1).normalize().multiplyScalar(0.18 + rnd() * 0.3)
      dir.addScaledVector(front, 0.15)
      const s = halo(this.sparkleOrigin, i % 3 === 0 ? '#FFFFFF' : i % 3 === 1 ? '#FFE3A3' : '#FFC1C1', 0.04)
      this.sparkles.push({ sprite: s, dir })
      this.globe.add(s)
    }

    // Chimney smoke: soft clay puffs that rise, swell and shrink away.
    this.smokeOrigin.copy(v3(meta.chimney))
    const puff = new THREE.IcosahedronGeometry(1, 2)
    const puffMat = new THREE.MeshStandardMaterial({ color: '#E9EEF2', roughness: 0.75, metalness: 0, transparent: true, opacity: 0.92 })
    this.smoke = new THREE.InstancedMesh(puff, puffMat, 7)
    this.smoke.frustumCulled = false
    this.owned.push(puff, puffMat)
    this.globe.add(this.smoke)
  }

  /** Train, smoke and sparkles: driven by time (and the view), so takes repeat exactly. */
  private animateDecorations(time: number, dt: number) {
    const { radius, y } = meta.track
    this.trainPhase += TRAIN.speed * dt
    const place = (node: THREE.Object3D | undefined, a: number) => {
      if (!node) return
      // Blender (R cos a, R sin a) is three.js (R cos a, y, -R sin a); +X faces along the track.
      node.position.set(radius * Math.cos(a), y + 0.003 * Math.abs(Math.sin(time * 9 + a * 3)), -radius * Math.sin(a))
      node.rotation.set(0, a + Math.PI / 2, 0)
    }
    place(this.nodes.Loco, this.trainPhase)
    place(this.nodes.Wagon, this.trainPhase - TRAIN.gap)

    if (this.smoke) {
      const m = new THREE.Matrix4()
      const q = new THREE.Quaternion()
      const p = new THREE.Vector3()
      const s = new THREE.Vector3()
      const amount = 0.55 + 0.45 * clamp01(this.view.lit)
      for (let i = 0; i < 7; i++) {
        // Few, well spaced puffs that swell as they rise and drift off to the right.
        if (i >= 4) { s.setScalar(0.0001); m.compose(p, q, s); this.smoke.setMatrixAt(i, m); continue }
        const k = ((time / 4.0 + i / 4) % 1 + 1) % 1
        const size = Math.sin(Math.PI * Math.min(1, k * 1.1)) * 0.05 * amount * (0.45 + 0.9 * k)
        p.copy(this.smokeOrigin).add(new THREE.Vector3(0.16 * k * k + 0.015 * Math.sin(time * 0.8 + i), 0.36 * k, -0.05 * k))
        s.setScalar(Math.max(0.0001, size))
        m.compose(p, q, s)
        this.smoke.setMatrixAt(i, m)
      }
      this.smoke.instanceMatrix.needsUpdate = true
    }

    const k = clamp01(this.view.sparkle)
    const out = 1 - (1 - k) ** 3
    this.sparkles.forEach(({ sprite, dir }, i) => {
      sprite.position.copy(this.sparkleOrigin).addScaledVector(dir, out).add(new THREE.Vector3(0, -0.12 * k * k, 0))
      const life = k > 0 && k < 1 ? Math.sin(Math.PI * k) : 0
      ;(sprite.material as THREE.SpriteMaterial).opacity = life * (0.7 + 0.3 * Math.sin(time * 20 + i))
      sprite.visible = life > 0
      sprite.scale.setScalar(0.02 + 0.035 * life)
    })
  }

  layers: Layers = { train: true, trim: true, floor: true, garland: true, snowfall: true }
  private layerNodes: Record<'train' | 'trim' | 'floor', THREE.Object3D[]> = { train: [], trim: [], floor: [] }

  /** Shows or hides decoration layers. */
  setLayers(layers: Partial<Layers>) {
    Object.assign(this.layers, layers)
    for (const key of ['train', 'trim', 'floor'] as const) for (const n of this.layerNodes[key]) n.visible = this.layers[key]
    if (this.smoke) this.smoke.visible = this.layers.trim
    this.decor.setLayers(this.layers.garland, this.layers.snowfall)
    this.apply()
  }

  setView(view: Partial<View>) {
    Object.assign(this.view, view)
    this.apply()
  }

  /** Sets rig values directly (hat, peek, wave, shake...). yaw and pitch here also reset the spring. */
  setRig(rig: Partial<Rig>) {
    Object.assign(this.rig, rig)
    if (rig.yaw !== undefined) Object.assign(this.spring, { yaw: rig.yaw, yawV: 0 }), (this.aim.yaw = rig.yaw)
    if (rig.pitch !== undefined) Object.assign(this.spring, { pitch: rig.pitch, pitchV: 0 }), (this.aim.pitch = rig.pitch)
    this.poseRig()
  }

  /** Points the head somewhere; the spring carries it there over the next frames. */
  setAim(aim: Partial<Aim>) {
    Object.assign(this.aim, aim)
  }

  /** A small nod: a downward kick to the pitch spring (degrees per second). */
  nod(kick = 40) {
    this.spring.pitchV += kick
  }

  setInsets(insets: Insets) {
    this.insets = insets
    this.apply()
  }

  setSize(width: number, height: number) {
    this.width = width
    this.height = height
    this.layout = width < 760 || width / height < 0.8 ? 'phone' : 'desktop'
    this.renderer.setSize(width, height, false)
    this.decor.setSize(width, height, this.layout)
    this.apply()
  }

  private poseRig() {
    const { yaw, pitch, shake, hat, peek, wave, swing } = this.rig
    const n = this.nodes
    if (!n.Snowman) return
    n.Snowman.quaternion.copy(blenderEuler(0, 0, meta.restYaw + 0.25 * yaw))
    n.Head.quaternion.copy(blenderEuler(pitch, 0, 0.75 * yaw + shake))
    // Blender local (x, y, z) is three.js (x, z, -y).
    n.Hat.position.set(-0.03 * peek, 0.19 - 0.078 * hat + 0.05 * peek, 0)
    n.Hat.quaternion.copy(blenderEuler(-6 + 4 * hat, 5 - 50 * peek, 0))
    n.ArmR.quaternion.copy(blenderEuler(25 * peek + swing, 25 - 100 * peek - 80 * wave, 10 - 45 * peek - 30 * wave))
    n.ArmL.quaternion.copy(blenderEuler(0, -25 * (1 - 0.3 * hat), -10))
  }

  private poses() {
    const phone = this.layout === 'phone'
    const opening: Pose = phone
      ? { target: new THREE.Vector3(0, 1.0, 0), elevation: 24, heading: -12, fov: 30, fit: [1.25, 1.3] }
      : { target: new THREE.Vector3(0, 0.9, 0), elevation: 22, heading: -12, fov: 28, fit: [1.85, 1.62] }
    const reveal: Pose = phone
      ? { target: new THREE.Vector3(0.0, 1.0, 0), elevation: 14, heading: -8, fov: 34, fit: [1.0, 0.72] }
      : { target: new THREE.Vector3(0.02, 0.98, 0), elevation: 12, heading: -8, fov: 30, fit: [1.12, 0.8] }
    // Keyboard open on a phone: head and hat in the small band left above the fields.
    const head = this.headRest.clone()
    const close: Pose = { target: head, elevation: 12, heading: -10, fov: 30, fit: [0.42, 0.3] }
    return { opening, reveal, close }
  }

  private apply() {
    const v = this.view
    const { opening, reveal, close } = this.poses()
    const lerpPose = (a: Pose, b: Pose, k: number): Pose => ({
      target: a.target.clone().lerp(b.target, k),
      elevation: THREE.MathUtils.lerp(a.elevation, b.elevation, k),
      heading: THREE.MathUtils.lerp(a.heading, b.heading, k),
      fov: THREE.MathUtils.lerp(a.fov, b.fov, k),
      fit: [THREE.MathUtils.lerp(a.fit[0], b.fit[0], k), THREE.MathUtils.lerp(a.fit[1], b.fit[1], k)],
    })
    this.placeCamera(lerpPose(lerpPose(opening, reveal, clamp01(v.push)), close, clamp01(v.close)))
    // Twilight: page, sky fill and key cool and dim; the environment drops so the lights carry the frame.
    const t = clamp01(v.twilight)
    this.clear.copy(this.pageColor).lerp(this.twilightColor, t)
    this.scene.environmentIntensity = THREE.MathUtils.lerp(0.6, 0.38, t)
    this.hemi.intensity = THREE.MathUtils.lerp(0.9, 0.55, t)
    this.hemi.color.set(STUDIO_SKY).lerp(new THREE.Color('#9FB1CC'), t)
    this.key.intensity = THREE.MathUtils.lerp(1.9, 1.0, t)
    this.key.color.set('#FFF6EA').lerp(new THREE.Color('#D9E2F5'), t)
    // Lights: windows and cabin by lit, the tree by its wave, the star by its flare.
    for (const g of this.glowing) g.mat.emissiveIntensity = g.glow * Math.max(0, g.by === 'bulbs' ? clamp01(v.bulbs * 1.2) : v[g.by])
    const n = this.halos.length
    this.halos.forEach((h, i) => {
      // Each bulb pops as the wave passes it, with a seeded flicker of up to 10% once lit.
      const on = clamp01((v.bulbs * (n + 4) - i) / 4)
      ;(h.material as THREE.SpriteMaterial).opacity = on * (0.55 + 0.25 * t)
      h.visible = on > 0
      h.scale.setScalar(0.06 + 0.035 * on)
    })
    if (this.starHalo) {
      ;(this.starHalo.material as THREE.SpriteMaterial).opacity = clamp01(v.star) * 0.75
      this.starHalo.visible = v.star > 0
      this.starHalo.scale.setScalar(0.22 * Math.max(0, v.star))
    }
    const ne = this.eaveHalos.length
    this.eaveHalos.forEach((h, i) => {
      ;(h.material as THREE.SpriteMaterial).opacity = clamp01((v.eave * (ne + 2) - i) / 2) * 0.8
      h.visible = this.layers.trim && (h.material as THREE.SpriteMaterial).opacity > 0
    })
    for (const h of this.lanternHalos) {
      ;(h.material as THREE.SpriteMaterial).opacity = clamp01(v.lit) * (0.5 + 0.3 * t)
      h.visible = this.layers.trim && v.lit > 0
    }
    this.lamp.intensity = 1.2 * clamp01(v.lit)
    this.spill.intensity = 2.4 * clamp01(v.lit) * (0.35 + 0.65 * clamp01(v.door))
    // Door.
    if (this.nodes.Door) this.nodes.Door.quaternion.copy(blenderEuler(0, 0, -105 * v.door))
    // Rock: roll about the base edge the globe tips onto, so it never sinks into the page.
    const a = rad(v.rock)
    const pivot = new THREE.Vector3(a > 0 ? -BASE_EDGE : BASE_EDGE, 0, 0)
    this.globe.quaternion.setFromAxisAngle(new THREE.Vector3(0, 0, 1), a)
    this.globe.position.copy(pivot).sub(pivot.clone().applyQuaternion(this.globe.quaternion))
    this.poseRig()
  }

  private placeCamera(p: Pose) {
    const cam = this.camera
    const { left, right, top, bottom } = this.insets
    const freeW = Math.max(80, this.width - left - right)
    const freeH = Math.max(80, this.height - top - bottom)
    cam.fov = p.fov
    cam.aspect = this.width / this.height
    const tanV = Math.tan(rad(p.fov / 2))
    const tanFreeV = tanV * (freeH / this.height)
    const tanFreeH = tanV * (freeW / this.height)
    const dist = Math.max(p.fit[0] / tanFreeH, p.fit[1] / tanFreeV)
    const e = rad(p.elevation)
    const h = rad(p.heading)
    cam.position.copy(p.target).add(new THREE.Vector3(Math.sin(h) * Math.cos(e), Math.sin(e), Math.cos(h) * Math.cos(e)).multiplyScalar(dist))
    cam.near = 0.05
    cam.far = dist + 20
    cam.lookAt(p.target)
    // Centre the view in the free area.
    cam.setViewOffset(this.width, this.height, -(left - right) / 2, (bottom - top) / 2, this.width, this.height)
    cam.updateProjectionMatrix()
  }

  /** Steps the head spring in fixed 1/120 s substeps (semi-implicit Euler). */
  private stepSpring(dt: number) {
    const s = this.spring
    const { omega: w, zeta: z } = this.aim
    const steps = Math.max(1, Math.ceil(dt * 120))
    const h = dt / steps
    for (let i = 0; i < steps; i++) {
      s.yawV += (w * w * (this.aim.yaw - s.yaw) - 2 * z * w * s.yawV) * h
      s.yaw += s.yawV * h
      s.pitchV += (w * w * (this.aim.pitch - s.pitch) - 2 * z * w * s.pitchV) * h
      s.pitch += s.pitchV * h
    }
    this.rig.yaw = s.yaw
    this.rig.pitch = s.pitch
  }

  /** CPU time of the last frame's update and draw submission, in ms (the GPU runs after). */
  cpuMs = 0

  render(time: number) {
    const t0 = performance.now()
    const dt = this.last < 0 ? 0 : Math.min(0.1, Math.max(0, time - this.last))
    this.last = time
    this.stepSpring(dt)
    this.swirlPhase += this.view.swirl * 3.2 * dt
    this.snow.update(time, this.view.settle, this.swirlPhase, this.view.swirl)
    this.poseRig()
    this.animateDecorations(time, dt)
    this.decor.update(time, { twilight: this.view.twilight, garland: this.view.garland, rock: this.view.rock, layout: this.layout }, this.height)
    const r = this.renderer
    r.info.reset()
    r.setClearColor(this.clear, 1)
    r.clear()
    r.render(this.decor.back, this.decor.camera)
    r.render(this.scene, this.camera)
    r.clearDepth()
    r.render(this.decor.front, this.decor.camera)
    this.cpuMs = performance.now() - t0
  }

  /** Screen position (CSS px) of the snowman's head, for checks. */
  headOnScreen() {
    const p = this.nodes.Head?.getWorldPosition(new THREE.Vector3()).project(this.camera)
    return p ? { x: (p.x * 0.5 + 0.5) * this.width, y: (-p.y * 0.5 + 0.5) * this.height } : null
  }

  stats() {
    const { render, memory } = this.renderer.info
    return { calls: render.calls, triangles: render.triangles, geometries: memory.geometries, textures: memory.textures, tier: this.tier, pixelRatio: this.renderer.getPixelRatio(), cpuMs: this.cpuMs }
  }

  dispose() {
    this.owned.forEach(o => o.dispose())
    this.renderer.dispose()
  }
}

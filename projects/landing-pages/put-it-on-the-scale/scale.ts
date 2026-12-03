import * as THREE from 'three'
import { Kit, arc, clay, puck, roundedBox, seeded, turn, type ProfilePoint } from './clay'
import { MANGOSTEEN_R, addHalf, addMangosteen, addTray, mangosteenMesh, type Built } from './produce'
import type { ProductId } from './content'

/**
 * The hero diorama: a market spring scale (cân đồng hồ) in brand green on a big bamboo tray, with
 * a mangosteen heap on its pan and a mangosteen split open in front. One unit is 30 cm; the full
 * tray has radius 1. At lift 0 the same scene is the mangosteen card: two whole fruit on a small
 * tray, with no scale. The card prints this pose, so the live render can take over on its pixels.
 */

/** Degrees of needle travel per kilogram: the dial reads 0 to 4 kg round the full circle. */
export const DEG_PER_KG = 90
export const MAX_FRUIT = 20

const BODY = { w: 0.78, h: 0.62, d: 0.44, r: 0.12 }
const DIAL = { r: 0.27, y: 0.32 }
const PAN = { r: 0.5, lift: 0.12 }

export type ScaleColors = { body: string; bodyDeep: string; dial: string; ink: string; hub: string; pan: string; tray: string; trayRim: string }

export type HeroPose = {
  /** 0 = the card's small tray with two whole fruit, 1 = the detail diorama's full tray. */
  lift: number
  /** 0–1: the scale springs up out of the tray (values over 1 overshoot). */
  rise: number
  /** 0 = the front fruit is whole, 1 = its top half has tipped back onto the tray. */
  split: number
}

/** One heap fruit: drop height above its rest (units), visible size (0 hides it) and squash. */
export type FruitPose = { y: number; s: number; squash: number }

export type Hero = Built & {
  /** How many fruit the pan can hold. */
  readonly capacity: number
  /** The centre of pan fruit `i`, in hero space. */
  fruitAt(i: number): THREE.Vector3
  /** The radius of one pan fruit. */
  readonly fruitRadius: number
  setPose(pose: HeroPose): void
  setHeap(poses: FruitPose[]): void
  /** Needle angle in degrees from 0 kg, and how far the pan has sunk (units). */
  setDial(degrees: number, dip: number): void
  /** Redraws the dial once the page fonts have loaded. */
  redrawDial(): void
  dispose(): void
}

/** The dial face: ticks every 100 g, longer every 500 g, numerals every kilogram, on cream. */
function dialTexture(colors: ScaleColors, size = 1024) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')!
  const c = size / 2
  ctx.fillStyle = colors.dial
  ctx.fillRect(0, 0, size, size)
  ctx.strokeStyle = colors.ink
  ctx.lineCap = 'round'
  for (let i = 0; i < 40; i++) {
    const a = (i / 40) * Math.PI * 2 - Math.PI / 2
    const major = i % 10 === 0
    const half = i % 5 === 0
    const r0 = c * (major ? 0.7 : half ? 0.76 : 0.8)
    ctx.lineWidth = size * (major ? 0.014 : half ? 0.01 : 0.006)
    ctx.beginPath()
    ctx.moveTo(c + Math.cos(a) * r0, c + Math.sin(a) * r0)
    ctx.lineTo(c + Math.cos(a) * c * 0.88, c + Math.sin(a) * c * 0.88)
    ctx.stroke()
  }
  ctx.fillStyle = colors.ink
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = `800 ${size * 0.19}px "Baloo 2"`
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2 - Math.PI / 2
    ctx.fillText(String(k), c + Math.cos(a) * c * 0.5, c + Math.sin(a) * c * 0.5)
  }
  ctx.font = `700 ${size * 0.065}px "Baloo 2"`
  ctx.fillStyle = colors.body
  ctx.fillText('kg', c, c + c * 0.28)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 8
  return texture
}

/**
 * Rest positions of the heap, in drop order, on a pan whose floor is y = 0. Fruit build a mound: a
 * centre, a ring of six, three on top in the hollows, then an outer ring.
 */
function heapPositions(r: number) {
  const h = 0.86 * r
  const out: THREE.Vector3[] = []
  const ring1 = (k: number) => new THREE.Vector3(Math.cos(k * Math.PI / 3) * 2 * r, 0, Math.sin(k * Math.PI / 3) * 2 * r)
  const hollow = (k: number) => {
    const a = (k + 0.5) * Math.PI / 3
    return new THREE.Vector3(Math.cos(a) * 2 * r / Math.sqrt(3), 1.633 * h, Math.sin(a) * 2 * r / Math.sqrt(3))
  }
  out.push(new THREE.Vector3(0, 0, 0), ring1(0), ring1(1), ring1(3), hollow(0), ring1(2), ring1(4), ring1(5), hollow(2), hollow(4))
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2 + Math.PI / 12
    out.push(new THREE.Vector3(Math.cos(a) * 3.75 * r, 0, Math.sin(a) * 3.75 * r))
  }
  return out
}

/** A front item's place on the tray: x, z in hero units. */
type Spot = { x: number; z: number }

/** What a product brings to the scale diorama. */
export type HeroSpec = {
  /** The card pose: its small tray's radius, and the framing sphere's radius and centre height. */
  card: { tray: number; radius: number; centre: number }
  /** Items that rest on the tray in front of the scale, at their card and detail places. */
  front: { item: THREE.Object3D; card: Spot; detail: Spot }[]
  /** A fruit that opens on the tray: two halves with cut faces at their origins, and its places. */
  split?: { bottom: THREE.Object3D; crown: THREE.Object3D; cut: number; card: Spot; detail: Spot }
  /** The pan's fruit: one mesh scaled by `unit`, base on y = 0, and their rest places in drop order. */
  heap: { mesh: THREE.Mesh; unit: number; rests: THREE.Vector3[]; layered: boolean }
}

const FRONT_R = MANGOSTEEN_R * 1.25
/** Where the top half comes to rest when the fruit is split open, relative to the bottom half. */
const CROWN_OPEN = { dx: -0.27, dz: -0.24, rotate: new THREE.Euler(1.05, 0.5, 0.25) }
const FLOOR = 0.05

const lerp = (a: number, b: number, t: number) => a + (b - a) * t

/** The mangosteen diorama: one whole fruit and one that splits open, and a 20-fruit heap. */
export function mangosteenSpec(): HeroSpec {
  const part = (build: (kit: Kit) => void) => {
    const kit = new Kit()
    build(kit)
    return kit.build({ roughness: 0.42, sheen: 0.2, clearcoat: 0.2 })
  }
  return {
    card: { tray: 0.3, radius: 0.3, centre: 0.09 },
    front: [{ item: part(kit => addMangosteen(kit, [0, 0, 0], FRONT_R, 0.6)), card: { x: -0.115, z: 0.02 }, detail: { x: -0.6, z: -0.16 } }],
    split: {
      bottom: part(kit => addHalf(kit, [0, 0, 0], [0, 0.4, 0], FRONT_R)),
      crown: part(kit => addHalf(kit, [0, 0, 0], [0, 0.4, 0], FRONT_R, true)),
      cut: 0.86 * FRONT_R - 0.004,
      card: { x: 0.13, z: 0.06 },
      detail: { x: -0.36, z: 0.46 },
    },
    heap: { mesh: mangosteenMesh(), unit: MANGOSTEEN_R, rests: heapPositions(MANGOSTEEN_R).slice(0, MAX_FRUIT), layered: true },
  }
}

/**
 * A larger fruit's diorama: the card's single fruit moves to the front of the tray, and up to four
 * of the same fruit fill the pan, the last one on top.
 */
export function wholeSpec(id: ProductId, build: () => Built): HeroSpec {
  const card = build()
  const pile = build()
  const mesh = pile.root.children.find(o => o instanceof THREE.Mesh) as THREE.Mesh
  mesh.geometry.computeBoundingBox()
  const box = mesh.geometry.boundingBox!
  const half = Math.max(box.max.x - box.min.x, box.max.z - box.min.z) / 2
  const height = box.max.y - box.min.y
  const a = Math.min(0.24, half * 0.92)
  const rests = [new THREE.Vector3(-a, 0, 0.04), new THREE.Vector3(a, 0, -0.04), new THREE.Vector3(0.02, 0, -a * 1.1), new THREE.Vector3(0, height * 0.72, 0)]
  if (id === 'pomelo') rests.splice(2, 1)
  const tray = card.radius * 1.08
  return {
    card: { tray, radius: tray * 1.02, centre: FLOOR * tray + card.centre * 0.7 },
    front: [{ item: card.root, card: { x: 0, z: 0 }, detail: { x: -0.5, z: 0.36 } }],
    heap: { mesh, unit: 1, rests, layered: false },
  }
}

export function createHero(colors: ScaleColors, spec: HeroSpec): Hero {
  const root = new THREE.Group()
  const trayKit = new Kit()
  addTray(trayKit, 1, { color: colors.tray, rim: colors.trayRim })
  const trayMesh = trayKit.build({ roughness: 0.62, sheen: 0.3 })
  root.add(trayMesh)

  // The scale stands back right, turned so its dial looks a little past the camera. It grows from its base.
  const scale = new THREE.Group()
  scale.rotation.y = THREE.MathUtils.degToRad(9)
  root.add(scale)
  const body = new Kit()
  const B = BODY
  // Feet, body, a darker waist band, and the post up to the pan.
  for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) body.add(puck(0.05, 0.04, 0.018), colors.bodyDeep, { at: [x * (B.w / 2 - 0.08), 0, z * (B.d / 2 - 0.07)] })
  body.add(roundedBox(B.w, B.h, B.d, B.r, 5), colors.body, { at: [0, 0.035 + B.h / 2, 0] }, { base: 0.035, reach: 0.1, min: 0.78 })
  body.add(roundedBox(B.w + 0.012, 0.05, B.d + 0.012, 0.025, 3), colors.bodyDeep, { at: [0, 0.035 + B.h - 0.13, 0] })
  // The dial: a raised bezel ring around a recessed face.
  const bezel: ProfilePoint[] = [{ r: 0, y: 0 }]
  arc(bezel, DIAL.r + 0.012, 0.012, 0.012, -90, 0, 3)
  arc(bezel, DIAL.r + 0.004, 0.045, 0.02, 0, 180, 8)
  bezel.push({ r: DIAL.r - 0.03, y: 0.006 }, { r: 0, y: 0.006 })
  body.add(turn(bezel, 64), colors.bodyDeep, { at: [0, 0.035 + DIAL.y, B.d / 2 + 0.004], rotate: [Math.PI / 2, 0, 0] })
  const post: ProfilePoint[] = [{ r: 0, y: 0 }, { r: 0.09, y: 0 }]
  arc(post, 0.06, 0.03, 0.03, 0, 90, 3)
  post.push({ r: 0.04, y: 0.07 }, { r: 0.04, y: PAN.lift + 0.06 }, { r: 0, y: PAN.lift + 0.06 })
  body.add(turn(post, 24), colors.bodyDeep, { at: [0, 0.035 + B.h - 0.01, 0] })
  const bodyMesh = body.build({ roughness: 0.48, sheen: 0.25, clearcoat: 0.15 })
  scale.add(bodyMesh)

  let faceMap = dialTexture(colors)
  const face = new THREE.Mesh(new THREE.CircleGeometry(DIAL.r - 0.02, 96), clay('#ffffff', { roughness: 0.55, sheen: 0.1 }))
  ;(face.material as THREE.MeshPhysicalMaterial).map = faceMap
  // The dial sits proud of the waist band, which runs round the body at the height of its top third.
  face.position.set(0, 0.035 + DIAL.y, B.d / 2 + 0.014)
  face.receiveShadow = true
  scale.add(face)

  // The needle turns about the dial centre; at 0 it points straight up.
  const needle = new THREE.Group()
  needle.position.copy(face.position).add(new THREE.Vector3(0, 0, 0.012))
  const nk = new Kit()
  const shaft = new THREE.Shape()
  shaft.moveTo(-0.012, -0.05)
  shaft.lineTo(0.012, -0.05)
  shaft.lineTo(0.004, DIAL.r * 0.82)
  shaft.lineTo(-0.004, DIAL.r * 0.82)
  shaft.closePath()
  const blade = new THREE.ExtrudeGeometry(shaft, { depth: 0.008, bevelEnabled: true, bevelThickness: 0.003, bevelSize: 0.003, bevelSegments: 2 })
  nk.add(blade, colors.ink)
  nk.add(puck(0.028, 0.02, 0.008), colors.hub, { rotate: [Math.PI / 2, 0, 0] })
  const needleMesh = nk.build({ roughness: 0.4, clearcoat: 0.3 })
  needle.add(needleMesh)
  scale.add(needle)

  // The pan rides on a group so it can sink; the heap rides with it.
  const PAN_Y = 0.035 + B.h + PAN.lift - 0.01
  const pan = new THREE.Group()
  pan.position.set(0, PAN_Y, 0)
  scale.add(pan)
  const pk = new Kit()
  const dish: ProfilePoint[] = [{ r: 0, y: 0 }]
  arc(dish, PAN.r * 0.6, 0.02, 0.02, -90, 0, 3)
  arc(dish, PAN.r - 0.025, 0.06, 0.025, -10, 180, 8)
  dish.push({ r: PAN.r - 0.07, y: 0.04 }, { r: 0, y: 0.035 })
  pk.add(turn(dish, 72), colors.pan, {}, { base: 0, reach: 0.04, min: 0.8 })
  const panMesh = pk.build({ roughness: 0.38, sheen: 0.2, clearcoat: 0.35 })
  pan.add(panMesh)

  const { rests, unit } = spec.heap
  spec.heap.mesh.geometry.computeBoundingBox()
  const bounds = spec.heap.mesh.geometry.boundingBox!
  const centreY = ((bounds.min.y + bounds.max.y) / 2) * unit
  const fruitRadius = (Math.max(bounds.max.x - bounds.min.x, bounds.max.z - bounds.min.z) / 2) * unit
  const max = rests.length
  const heap = new THREE.InstancedMesh(spec.heap.mesh.geometry, spec.heap.mesh.material, max)
  heap.castShadow = heap.receiveShadow = true
  heap.position.y = 0.035
  pan.add(heap)
  const rand = seeded(17)
  const tilt = spec.heap.layered ? 0.35 : 0.12
  const turns = rests.map(() => new THREE.Quaternion().setFromEuler(new THREE.Euler((rand() - 0.5) * tilt, rand() * Math.PI * 2, (rand() - 0.5) * tilt)))
  // Lower layers sit in their neighbours' shadow.
  const shade = new THREE.Color()
  rests.forEach((p, i) => heap.setColorAt(i, shade.setScalar(p.y > 0 || !spec.heap.layered ? 1 : 0.86)))

  spec.front.forEach(f => root.add(f.item))
  const split = spec.split
  if (split) root.add(split.bottom, split.crown)
  const closed = new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI, 0, 0))
  const opened = new THREE.Quaternion().setFromEuler(CROWN_OPEN.rotate)

  const m = new THREE.Matrix4()
  const q = new THREE.Quaternion()
  const at = new THREE.Vector3()
  const size = new THREE.Vector3()
  const hidden: FruitPose = { y: 0, s: 0, squash: 0 }

  const hero: Hero = {
    root,
    capacity: max,
    fruitRadius: fruitRadius,
    fruitAt(i) {
      root.updateMatrixWorld(true)
      const v = rests[Math.max(0, Math.min(max - 1, i))].clone()
      v.y += centreY
      return heap.localToWorld(v)
    },
    radius: 1.02,
    centre: 0.5,
    setPose({ lift, rise, split: open }) {
      // The tray grows around the fruit, which keep their true size and spread out across it.
      const ts = lerp(spec.card.tray, 1, lift)
      trayMesh.scale.setScalar(ts)
      const floor = FLOOR * ts
      for (const f of spec.front) f.item.position.set(lerp(f.card.x, f.detail.x, lift), floor, lerp(f.card.z, f.detail.z, lift))
      if (split) {
        const sx = lerp(split.card.x, split.detail.x, lift)
        const sz = lerp(split.card.z, split.detail.z, lift)
        split.bottom.position.set(sx, floor + split.cut, sz)
        // The top half lifts off in an arc, turns over and lands tipped on the tray beside its bottom.
        const s = Math.min(1, Math.max(0, open))
        const arcHeight = Math.sin(Math.PI * s) * 0.22
        const restY = lerp(floor + split.cut, floor + 0.11, s)
        split.crown.position.set(sx + CROWN_OPEN.dx * s, restY + arcHeight, sz + CROWN_OPEN.dz * s)
        split.crown.quaternion.slerpQuaternions(closed, opened, s)
      }
      scale.position.set(0.16 * ts, floor, -0.2 * ts)
      scale.visible = rise > 0.001
      scale.scale.setScalar(Math.max(0.001, rise))
      hero.radius = lerp(spec.card.radius, 1.02, lift)
      hero.centre = lerp(spec.card.centre, 0.5, lift)
    },
    setHeap(poses) {
      heap.count = max
      for (let i = 0; i < max; i++) {
        const p = poses[i] ?? hidden
        at.copy(rests[i])
        at.y += p.y
        const r = unit * p.s
        size.set(r * (1 + p.squash * 0.5), r * (1 - p.squash), r * (1 + p.squash * 0.5))
        q.copy(turns[i])
        heap.setMatrixAt(i, m.compose(at, q, size))
      }
      heap.instanceMatrix.needsUpdate = true
      if (heap.instanceColor) heap.instanceColor.needsUpdate = true
    },
    setDial(degrees, dip) {
      needle.rotation.z = -THREE.MathUtils.degToRad(degrees)
      pan.position.y = PAN_Y - dip
    },
    redrawDial() {
      const next = dialTexture(colors)
      ;(face.material as THREE.MeshPhysicalMaterial).map = next
      faceMap.dispose()
      faceMap = next
    },
    dispose() {
      const meshes = new Set<THREE.Mesh>([bodyMesh, needleMesh, trayMesh, panMesh, spec.heap.mesh])
      root.traverse(o => { if (o instanceof THREE.Mesh && o !== heap) meshes.add(o) })
      meshes.forEach(mesh => {
        mesh.geometry.dispose()
        ;(mesh.material as THREE.Material).dispose()
      })
      face.geometry.dispose()
      ;(face.material as THREE.Material).dispose()
      faceMap.dispose()
      heap.dispose()
    },
  }
  hero.setPose({ lift: 1, rise: 1, split: 1 })
  hero.setHeap([])
  return hero
}

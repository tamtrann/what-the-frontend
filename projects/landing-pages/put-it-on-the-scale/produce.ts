import * as THREE from 'three'
import { Kit, arc, ball, clay, place, puck, ribbon, roundedBox, seeded, slab, soften, turn, type ProfilePoint, type Tint } from './clay'
import type { ProductId } from './content'

/**
 * Clay produce, at true relative size: one unit is 30 cm, so a mangosteen is 0.2 across. Each
 * builder returns a group whose base rests on y = 0, centred on the origin.
 */

export type Built = { root: THREE.Group; /** Radius of the sphere that frames it. */ radius: number; /** Height of the framing centre. */ centre: number }

const mix = (a: string, b: string) => {
  const ca = new THREE.Color(a)
  const cb = new THREE.Color(b)
  return (t: number) => ca.clone().lerp(cb, Math.min(1, Math.max(0, t)))
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

export const FRUIT = {
  rind: '#4B2140',
  rindCut: '#B5395E',
  flesh: '#F7F2E8',
  calyx: '#6E7A3C',
  calyxDeep: '#55602C',
  stalk: '#7A6038',
}

/* ------------------------------------------------------------------ mangosteen */

export const MANGOSTEEN_R = 0.1
const MANGOSTEEN_H = 0.86

/** The body profile, from the bottom pole to the top pole, radius 1 at the equator. */
function mangosteenProfile(): ProfilePoint[] {
  const points: ProfilePoint[] = []
  for (let i = 0; i <= 24; i++) {
    const a = -Math.PI / 2 + (i / 24) * Math.PI
    // Slightly flattened at both poles, a touch fuller above the equator.
    const r = Math.cos(a) * (1 + 0.03 * Math.sin(a))
    const y = Math.sin(a) * MANGOSTEEN_H * (a > 0 ? 0.96 : 1) * (1 - 0.06 * Math.pow(Math.abs(Math.sin(a)), 6))
    points.push({ r, y })
  }
  return points
}

type Add = (geometry: THREE.BufferGeometry, color: string | Tint, ao?: { base?: number; reach?: number; min?: number }) => void

/** Adds parts through a group transform, so a sub-assembly can be posed as a whole. */
function through(kit: Kit, at: [number, number, number], rotate: [number, number, number], scale: number): Add {
  const g = new THREE.Object3D()
  g.position.set(...at)
  g.rotation.set(...rotate)
  g.scale.setScalar(scale)
  g.updateMatrixWorld()
  return (geometry, color, ao = {}) => {
    let local: Tint | string = color
    if (typeof color === 'function') {
      // Sample the tint in the part's own frame, before the transform.
      const position = geometry.getAttribute('position') as THREE.BufferAttribute
      const colors: THREE.Color[] = []
      const p = new THREE.Vector3()
      for (let i = 0; i < position.count; i++) colors.push(color(p.fromBufferAttribute(position, i)).clone())
      let n = 0
      local = () => colors[n++]
    }
    geometry.applyMatrix4(g.matrixWorld)
    const base = ao.base === undefined ? undefined : at[1] + ao.base * scale
    kit.add(geometry, local, {}, { ...ao, base, reach: (ao.reach ?? 0.05) * scale })
  }
}

/** Mirrors a part top to bottom and restores its outward winding. */
function mirrorY(geometry: THREE.BufferGeometry) {
  geometry.scale(1, -1, 1)
  const index = geometry.index
  if (index) {
    for (let k = 0; k < index.count; k += 3) {
      const t = index.getX(k + 1)
      index.setX(k + 1, index.getX(k + 2))
      index.setX(k + 2, t)
    }
  }
  geometry.computeVertexNormals()
  return geometry
}

/** Four thick sepals draped over the shoulder and a stalk, for a fruit whose equator is at y = 0. */
function calyx(add: Add) {
  const top = MANGOSTEEN_H * 0.93
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.4
    const shape = new THREE.Shape()
    shape.moveTo(0, -0.2)
    shape.bezierCurveTo(0.24, -0.16, 0.26, 0.24, 0, 0.44)
    shape.bezierCurveTo(-0.26, 0.24, -0.24, -0.16, 0, -0.2)
    const sepal = slab(shape, 0.1, 0.04, 16)
    // Bend it down over the shoulder: the farther out, the lower.
    const pos = sepal.getAttribute('position') as THREE.BufferAttribute
    for (let k = 0; k < pos.count; k++) {
      const out = Math.max(0, -pos.getZ(k) + 0.15)
      pos.setY(k, pos.getY(k) - out * out * 0.8)
    }
    sepal.computeVertexNormals()
    sepal.rotateY(a)
    sepal.translate(0, top - 0.05, 0)
    add(sepal, i % 2 ? FRUIT.calyx : FRUIT.calyxDeep)
  }
  const stalk: ProfilePoint[] = [{ r: 0, y: 0 }]
  arc(stalk, 0.07, 0.03, 0.03, -90, 0, 3)
  stalk.push({ r: 0.06, y: 0.2 })
  arc(stalk, 0.035, 0.22, 0.035, 0, 90, 3)
  stalk.push({ r: 0, y: 0.255 })
  const s = turn(stalk, 14)
  s.translate(0, top + 0.02, 0)
  add(s, FRUIT.stalk)
}

const rindTone = mix('#3A1832', '#5A2A4D')

/** A whole mangosteen in a kit, resting on `at`. */
export function addMangosteen(kit: Kit, at: [number, number, number], scale = MANGOSTEEN_R, yaw = 0) {
  const add = through(kit, [at[0], at[1] + MANGOSTEEN_H * scale, at[2]], [0, yaw, 0], scale)
  add(turn(mangosteenProfile(), 40), (p: THREE.Vector3) => rindTone(p.y / (MANGOSTEEN_H * 2) + 0.5), { base: -MANGOSTEEN_H, reach: 0.5, min: 0.7 })
  calyx(add)
}

/** One mangosteen as its own mesh, for the instanced heap: unit radius, base on y = 0. */
export function mangosteenMesh() {
  const kit = new Kit()
  addMangosteen(kit, [0, 0, 0], 1)
  return kit.build({ roughness: 0.42, sheen: 0.2, clearcoat: 0.25 })
}

/**
 * Half a mangosteen cut at the equator, posed by `at`/`rotate` with the cut face at its origin facing
 * +y: the rind cup, its magenta cut ring and six domed cream segments. With `crown`, it is the top
 * half, so its calyx hangs from the pole below the cup.
 */
export function addHalf(kit: Kit, at: [number, number, number], rotate: [number, number, number], scale = MANGOSTEEN_R, crown = false) {
  const add = through(kit, at, rotate, scale)
  const wall = 0.2
  const cup: ProfilePoint[] = mangosteenProfile().filter(p => p.y <= 0.001).map(p => ({ r: p.r * 0.999, y: p.y }))
  cup.pop()
  arc(cup, 1 - 0.035, -0.035, 0.035, 0, 90, 4)
  cup.push({ r: 1 - wall, y: 0 }, { r: 1 - wall - 0.03, y: -0.09 }, { r: 0, y: -0.13 })
  const shell = turn(cup, 40)
  const rim = new THREE.Color(FRUIT.rindCut)
  const tint: Tint = p => (p.y > -0.04 && Math.hypot(p.x, p.z) < 0.99 ? rim : rindTone(0.5 + p.y / MANGOSTEEN_H * 0.5))
  // Top halves are fuller above the equator; near enough to share the bottom's cup.
  add(shell, tint, { base: -MANGOSTEEN_H, reach: 0.4, min: 0.72 })
  for (let i = 0; i < 6; i++) {
    const a0 = (i / 6) * Math.PI * 2 + 0.06
    const a1 = ((i + 1) / 6) * Math.PI * 2 - 0.06
    const outer = i === 3 ? 0.66 : 0.74
    const shape = new THREE.Shape()
    shape.moveTo(Math.cos((a0 + a1) / 2) * 0.07, Math.sin((a0 + a1) / 2) * 0.07)
    for (let k = 0; k <= 10; k++) {
      const a = a0 + (a1 - a0) * (k / 10)
      shape.lineTo(Math.cos(a) * outer, Math.sin(a) * outer)
    }
    shape.closePath()
    const seg = slab(shape, 0.17, 0.075, 6)
    seg.translate(0, -0.12, 0)
    add(seg, FRUIT.flesh, { base: -0.06, reach: 0.06, min: 0.75 })
  }
  if (crown) {
    // The calyx sits on the far pole: build it upright, then mirror it under the cup.
    calyx((geometry, color, ao) => add(mirrorY(geometry), color, ao))
  }
}

/* ------------------------------------------------------------------ other produce */

/** Hòa Lộc mango: long, a little bent, gold with a green-gold shoulder. */
function mango(): Built {
  const kit = new Kit()
  const points: ProfilePoint[] = []
  for (let i = 0; i <= 26; i++) {
    const t = i / 26
    const a = -Math.PI / 2 + t * Math.PI
    // Fuller toward the stem, tapering to a soft beak.
    const r = Math.cos(a) * (0.115 + 0.02 * Math.sin(a))
    points.push({ r, y: (Math.sin(a) + 1) * 0.2 })
  }
  const body = turn(points, 40)
  const pos = body.getAttribute('position') as THREE.BufferAttribute
  for (let k = 0; k < pos.count; k++) {
    const y = pos.getY(k)
    // Bend into the kidney curve and flatten the cheeks a little.
    pos.setX(k, pos.getX(k) + Math.pow((y - 0.2) / 0.2, 2) * 0.05)
    pos.setZ(k, pos.getZ(k) * 0.84)
  }
  body.computeVertexNormals()
  body.rotateZ(Math.PI / 2 + 0.08)
  body.translate(0.2, 0.122, 0)
  const shoulder = mix('#F2B53A', '#B9B53E')
  kit.add(body, (p: THREE.Vector3) => shoulder(smooth(-0.02, -0.19, p.x - 0.04 * (p.y - 0.14))), {}, { base: 0, reach: 0.08, min: 0.7 })
  const stem: ProfilePoint[] = [{ r: 0, y: 0 }, { r: 0.018, y: 0 }, { r: 0.014, y: 0.035 }, { r: 0, y: 0.04 }]
  kit.add(turn(stem, 10), '#7B6A3A', { at: [-0.205, 0.15, 0], rotate: [0, 0, 1.4] })
  const root = new THREE.Group()
  const mesh = kit.build({ roughness: 0.45, sheen: 0.05, clearcoat: 0.2 })
  root.add(mesh)
  return { root, radius: 0.24, centre: 0.13 }
}

/** Dragon fruit: a magenta ovoid with bent bracts from magenta to lime. */
function dragonfruit(): Built {
  const kit = new Kit()
  const rand = seeded(5)
  const points: ProfilePoint[] = []
  for (let i = 0; i <= 24; i++) {
    const a = -Math.PI / 2 + (i / 24) * Math.PI
    points.push({ r: Math.cos(a) * 0.15, y: (Math.sin(a) + 1) * 0.19 })
  }
  const body = turn(points, 36)
  body.rotateZ(Math.PI / 2)
  body.translate(0.19, 0.14, 0)
  kit.add(body, '#D93B76', {}, { base: 0, reach: 0.08, min: 0.68 })
  const bract = mix('#D93B76', '#B6D64A')
  for (let i = 0; i < 12; i++) {
    const along = 0.06 + (i / 11) * 0.3
    const ring = (i * 2.39996) % (Math.PI * 2)
    const x = along - 0.19
    const r = 0.15 * Math.sqrt(Math.max(0, 1 - Math.pow(x / 0.19, 2))) * 0.96
    const base = new THREE.Vector3(x, 0.14 + Math.cos(ring) * r, Math.sin(ring) * r)
    if (base.y < 0.04) continue
    const out = new THREE.Vector3(0, Math.cos(ring), Math.sin(ring))
    const len = 0.07 + rand() * 0.03
    const tip = base.clone().addScaledVector(out, len * 0.55).add(new THREE.Vector3(-len * 0.8, 0, 0))
    const mid = base.clone().addScaledVector(out, len * 0.15).add(new THREE.Vector3(-len * 0.45, 0, 0))
    const curve = new THREE.QuadraticBezierCurve3(base, mid, tip)
    const g = ribbon(curve, t => 0.022 * (1 - t * 0.75), 16, 8)
    kit.add(g, (p: THREE.Vector3) => bract(smooth(0, len * 0.9, p.distanceTo(base))), {}, {})
  }
  // The crown of bracts at the far end.
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2
    const base = new THREE.Vector3(-0.18, 0.14, 0)
    const tip = base.clone().add(new THREE.Vector3(-0.05, Math.cos(a) * 0.05, Math.sin(a) * 0.05))
    const g = ribbon(new THREE.QuadraticBezierCurve3(base, base.clone().lerp(tip, 0.5).add(new THREE.Vector3(0.01, 0, 0)), tip), t => 0.02 * (1 - t * 0.7), 10, 8)
    kit.add(g, (p: THREE.Vector3) => bract(smooth(0, 0.06, p.distanceTo(base))))
  }
  const root = new THREE.Group()
  const mesh = kit.build({ roughness: 0.45, sheen: 0.2, clearcoat: 0.2 })
  root.add(mesh)
  return { root, radius: 0.24, centre: 0.14 }
}

/** Green-skin pomelo: a pear-necked sphere with two leaves on its stem. */
function pomelo(): Built {
  const kit = new Kit()
  const points: ProfilePoint[] = []
  for (let i = 0; i <= 28; i++) {
    const t = i / 28
    const a = -Math.PI / 2 + t * Math.PI
    let r = Math.cos(a) * 0.3
    let y = (Math.sin(a) + 1) * 0.27
    // Pull the top into a short neck.
    const neck = smooth(0.55, 1, t)
    r *= 1 - neck * 0.35
    y += neck * 0.07
    points.push({ r, y })
  }
  const body = turn(points, 48)
  const skin = mix('#5E9A3A', '#9CC456')
  kit.add(body, (p: THREE.Vector3) => skin(p.y / 0.6 + 0.1 * Math.sin(p.x * 30) * 0), {}, { base: 0, reach: 0.12, min: 0.68 })
  kit.add(turn([{ r: 0, y: 0 }, { r: 0.022, y: 0 }, { r: 0.016, y: 0.05 }, { r: 0, y: 0.055 }], 10), '#6B5A34', { at: [0, 0.6, 0] })
  for (const [yaw, tilt] of [[-0.9, 0.55], [0.7, 0.4]]) {
    const shape = new THREE.Shape()
    shape.moveTo(0, 0)
    shape.bezierCurveTo(0.07, 0.04, 0.1, 0.16, 0, 0.24)
    shape.bezierCurveTo(-0.1, 0.16, -0.07, 0.04, 0, 0)
    const leaf = slab(shape, 0.02, 0.008, 12)
    leaf.rotateX(tilt)
    leaf.rotateY(yaw)
    kit.add(leaf, '#2F6B34', { at: [0, 0.63, 0] })
  }
  const root = new THREE.Group()
  // A real pomelo is three mangosteens across; 0.78 keeps a pan of three below the scale's height.
  const mesh = kit.build({ roughness: 0.5, sheen: 0.3 })
  mesh.geometry.scale(0.78, 0.78, 0.78)
  root.add(mesh)
  return { root, radius: 0.35, centre: 0.31 }
}

/** Bok choy lying on its side, tied with a band. */
function bokchoy(): Built {
  // Lying on its side, base toward -x: pale stalks bunched at the base, dark spoon blades fanning out.
  const kit = new Kit()
  const rand = seeded(3)
  const blade = mix('#5AA044', '#2C6A2B')
  const stalk = '#E6F0D2'
  const leaves: [number, number, number][] = [[0, 0.06, 0], [0.22, 0.09, 0.06], [-0.22, 0.09, -0.05], [0.42, 0.05, 0.1], [-0.42, 0.05, -0.1], [0.1, 0.12, 0.02], [-0.1, 0.12, -0.02]]
  leaves.forEach(([fan, lift, twist], i) => {
    const base = new THREE.Vector3(-0.26, 0.032 + lift * 0.2, fan * 0.05)
    const end = new THREE.Vector3(0.02, 0.034 + lift * 0.45, fan * 0.32)
    const mid = base.clone().lerp(end, 0.5).add(new THREE.Vector3(0, 0.015, 0))
    const s = ribbon(new THREE.QuadraticBezierCurve3(base, mid, end), t => 0.034 * (1 - t * 0.3), 16, 12)
    s.scale(1, 0.75, 1)
    kit.add(s, stalk, {}, { base: 0, reach: 0.05, min: 0.78 })
    const b = ball(1, 1, 24)
    const len = 0.17 + rand() * 0.03
    b.scale(len, 0.03, 0.1 + rand() * 0.015)
    b.rotateX(twist)
    b.rotateZ(lift * 0.6)
    b.rotateY(-fan * 1.3)
    b.translate(end.x + len * 0.8, end.y + 0.012 + i * 0.004, end.z + fan * 0.22)
    kit.add(b, (p: THREE.Vector3) => blade(smooth(0.02, 0.3, p.x)), {}, { base: 0, reach: 0.04, min: 0.8 })
  })
  kit.add(puck(0.062, 0.04, 0.016), "#C9A66B", { at: [-0.2, 0.05, 0], rotate: [0, 0, Math.PI / 2] })
  const root = new THREE.Group()
  root.add(kit.build({ roughness: 0.55, sheen: 0.3 }))
  return { root, radius: 0.34, centre: 0.1 }
}

/** Red tilapia: a deep, flat fish lying on its side, with a forked tail, fins and an eye. */
function tilapia(): Built {
  const kit = new Kit()
  const points: ProfilePoint[] = []
  for (let i = 0; i <= 24; i++) {
    const t = i / 24
    const a = -Math.PI / 2 + t * Math.PI
    // Blunt head (t = 1), body thinning toward the tail (t = 0).
    const r = Math.cos(a) * (0.16 + 0.04 * Math.sin(a)) * (0.35 + 0.65 * smooth(0, 0.35, t))
    points.push({ r, y: (Math.sin(a) + 1) * 0.3 })
  }
  const body = turn(points, 36)
  body.scale(1, 1, 0.38)
  body.rotateZ(-Math.PI / 2)
  body.rotateX(Math.PI / 2)
  // Now the length runs along x (head at +x), depth along z, thickness along y.
  body.translate(-0.3, 0.07, 0)
  const skin = mix('#E8826E', '#D9533F')
  kit.add(body, (p: THREE.Vector3) => skin(smooth(-0.1, 0.12, p.z)).lerp(new THREE.Color('#F6D9C8'), smooth(0.02, -0.12, p.z) * 0.6), {}, { base: 0, reach: 0.05, min: 0.75 })
  const tail = new THREE.Shape()
  tail.moveTo(0, 0)
  tail.bezierCurveTo(-0.06, 0.04, -0.12, 0.1, -0.15, 0.12)
  tail.quadraticCurveTo(-0.11, 0, -0.15, -0.12)
  tail.bezierCurveTo(-0.12, -0.1, -0.06, -0.04, 0, 0)
  const t = slab(tail, 0.024, 0.01, 12)
  t.rotateX(Math.PI)
  kit.add(t, '#D9533F', { at: [-0.29, 0.085, 0] })
  const fin = new THREE.Shape()
  fin.moveTo(-0.16, 0)
  fin.bezierCurveTo(-0.1, 0.07, 0.06, 0.08, 0.12, 0)
  fin.lineTo(-0.16, 0)
  const dorsal = slab(fin, 0.018, 0.008, 12)
  dorsal.rotateX(Math.PI)
  kit.add(dorsal, '#C9483A', { at: [0, 0.07, -0.135] })
  kit.add(ball(0.03, 1, 16), '#F7F2E8', { at: [0.2, 0.12, -0.04] })
  kit.add(ball(0.017, 1, 12), '#2A1B22', { at: [0.205, 0.137, -0.042] })
  const root = new THREE.Group()
  root.add(kit.build({ roughness: 0.38, sheen: 0.2, clearcoat: 0.4 }))
  return { root, radius: 0.36, centre: 0.07 }
}

/** Three eggs in a pulp tray piece. */
function eggs(): Built {
  const kit = new Kit()
  const tray = roundedBox(0.56, 0.08, 0.22, 0.035)
  tray.translate(0, 0.04, 0)
  kit.add(tray, '#D9D1C2', {}, { base: 0, reach: 0.05, min: 0.78 })
  const egg: ProfilePoint[] = []
  for (let i = 0; i <= 24; i++) {
    const a = -Math.PI / 2 + (i / 24) * Math.PI
    const s = Math.sin(a)
    egg.push({ r: Math.cos(a) * 0.075 * (1 - 0.12 * s), y: (s + 1) * 0.1 * (s > 0 ? 1.06 : 1) })
  }
  const tones = ['#E8C29A', '#EFD2AE', '#E2B98E']
  ;[-0.17, 0, 0.17].forEach((x, i) => kit.add(turn(egg, 32), tones[i], { at: [x, 0.05, 0], rotate: [0, 0, (i - 1) * 0.08] }, { base: 0.05, reach: 0.05, min: 0.7 }))
  const root = new THREE.Group()
  root.add(kit.build({ roughness: 0.55, sheen: 0.2 }))
  return { root, radius: 0.32, centre: 0.1 }
}

/** A mangosteen alone, for cards: two fruit, one leaning on the other. */
function mangosteenPair(): Built {
  const kit = new Kit()
  addMangosteen(kit, [-0.07, 0, 0.02], MANGOSTEEN_R, 0.3)
  addHalf(kit, [0.12, 0.08, 0.04], [0.3, 0, -0.25])
  const root = new THREE.Group()
  root.add(kit.build({ roughness: 0.42, sheen: 0.2, clearcoat: 0.25 }))
  return { root, radius: 0.22, centre: 0.1 }
}

export const PRODUCE: Record<ProductId, () => Built> = {
  mangosteen: mangosteenPair,
  mango,
  dragonfruit,
  pomelo,
  bokchoy,
  tilapia,
  eggs,
}

/** The round bamboo tray (mẹt) everything sits on: a shallow dish with a rolled rim and grooves. */
export function addTray(kit: Kit, radius: number, { color = '#E6D3A8', rim = '#D9C08C' } = {}) {
  const lip = radius * 0.06
  const floor = radius * 0.05
  const p: ProfilePoint[] = [{ r: 0, y: 0 }]
  arc(p, radius - lip * 1.3, lip * 0.5, lip * 0.5, -90, 0, 5)
  arc(p, radius - lip, floor + lip * 0.4, lip, 0, 180, 10)
  p.push({ r: radius - lip * 2.2, y: floor }, { r: 0, y: floor })
  kit.add(turn(p, 72), (q: THREE.Vector3) => new THREE.Color(Math.hypot(q.x, q.z) > radius - lip * 2.1 ? rim : color), {}, { base: 0, reach: lip, min: 0.78 })
  // Woven rings: low cords on the floor.
  for (const f of [0.32, 0.56, 0.78]) {
    const ring = new THREE.TorusGeometry(radius * f, radius * 0.012, 8, 96)
    ring.rotateX(Math.PI / 2)
    ring.scale(1, 0.4, 1)
    kit.add(ring, rim, { at: [0, floor, 0] })
  }
  return floor
}

/** A product on a small tray, for cards. */
export function onTray(built: Built, trayRadius: number): Built {
  const kit = new Kit()
  const floor = addTray(kit, trayRadius)
  const root = new THREE.Group()
  root.add(kit.build({ roughness: 0.7, sheen: 0.3 }))
  built.root.position.y = floor
  root.add(built.root)
  return { root, radius: Math.max(trayRadius, built.radius) * 1.02, centre: floor + built.centre * 0.7 }
}

export { clay, place, soften }

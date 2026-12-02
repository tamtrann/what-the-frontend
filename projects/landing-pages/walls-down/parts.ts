import * as THREE from 'three'
import { arc, ball, Kit, place, puck, roundedBox, slab, turn, type Occlusion, type ProfilePoint, type Tint } from './clay'

/**
 * Furniture and garden pieces, each a few chunky bevelled forms in matte clay. A Pen draws into a Kit
 * from a local origin and turn, so a piece is written once and placed anywhere.
 */

export const PAL = {
  page: '#FFFFFF',
  backdrop: '#F4F2EC',
  ink: '#222222',
  lawn: '#8CC96B',
  lawn2: '#82BF62',
  hedge: '#6AA85A',
  leaf: '#7DBE5E',
  leaf2: '#93CF6E',
  trunk: '#B98A62',
  pool: '#5CCFDF',
  poolTile: '#A9E4EA',
  facade: '#F4E9D4',
  trim: '#FBF7F0',
  slate: '#4F607A',
  slateDark: '#435268',
  wood: '#D9B48A',
  woodDark: '#C49A6E',
  sand: '#E2C9A6',
  stone: '#DCD3C6',
  glass: '#BFDDF0',
  brand: '#FF385C',
  brandSoft: '#F7A1AE',
  peach: '#F4C2B3',
  mint: '#BEE0C8',
  powder: '#BCD4EE',
  aqua: '#C2E3E7',
  sandWall: '#EBDCC6',
  white: '#FBFAF7',
  fabric: '#EDE6DA',
  fabricBlue: '#9FBEDD',
  fabricPeach: '#F3B9A7',
  fabricMint: '#A9D3B4',
  steel: '#C9CED6',
  dark: '#4B5565',
}

/**
 * A rounded box with its base on y = 0. Two bevel segments (300 triangles) roll a soft highlight on
 * furniture; small repeated parts (pickets, planks, frames, caps) use one (108 triangles).
 */
export function box(w: number, h: number, d: number, r = 0.04, segments = 2) {
  return roundedBox(w, h, d, r, segments).translate(0, h / 2, 0)
}

export type Foot = { x: number; z: number; w: number; d: number; rot: number }

export class Pen {
  private readonly matrix = new THREE.Matrix4()
  /**
   * `feet` collects footprints drawn so far (house-local x, z, width, depth, turn), for the floor's
   * occlusion; pens made with `at` share it.
   */
  constructor(readonly kit: Kit, readonly origin: THREE.Vector3, readonly rot = 0, readonly base = origin.y, readonly feet: Foot[] = []) {
    this.matrix.makeRotationY(rot).setPosition(origin)
  }

  /** A pen inside this one, at a local point and turn. */
  at(x: number, z: number, rot = 0, y = 0) {
    const o = new THREE.Vector3(x, y, z).applyMatrix4(this.matrix)
    return new Pen(this.kit, o, this.rot + rot, this.base, this.feet)
  }

  add(g: THREE.BufferGeometry, color: THREE.ColorRepresentation | Tint, at: [number, number, number] = [0, 0, 0], rotate: [number, number, number] = [0, 0, 0], ao: Occlusion = {}) {
    place(g, { at, rotate })
    g.applyMatrix4(this.matrix)
    this.kit.add(g, color, {}, { base: this.base, reach: 0.14, min: 0.62, ...ao })
    return this
  }

  /** Records a footprint for the floor's occlusion, centred on a local point. */
  foot(x: number, z: number, w: number, d: number) {
    const c = new THREE.Vector3(x, 0, z).applyMatrix4(this.matrix)
    this.feet.push({ x: c.x, z: c.z, w, d, rot: this.rot })
    return this
  }
}

/* ------------------------------------------------------------ furniture */

/** A bed with its head at local -z. */
export function bed(pen: Pen, w: number, l: number, { sheet = '#E3D7C5', blanket = PAL.fabricPeach, frame = PAL.wood, pillows = 2 } = {}) {
  pen.foot(0, 0, w, l)
  pen.add(box(w, 0.3, l, 0.06), frame, [0, 0, 0])
  pen.add(box(w - 0.08, 0.2, l - 0.12, 0.08), sheet, [0, 0.28, 0.02])
  // The blanket folds back over the foot two thirds.
  pen.add(box(w - 0.02, 0.2, l * 0.62, 0.08), blanket, [0, 0.3, l * 0.19])
  pen.add(box(w - 0.06, 0.06, 0.16, 0.03), sheet, [0, 0.46, l * 0.19 - l * 0.31 + 0.06])
  const pw = pillows === 2 ? (w - 0.24) / 2 : w - 0.3
  for (let i = 0; i < pillows; i++) {
    const x = pillows === 2 ? (i ? 1 : -1) * (pw / 2 + 0.05) : 0
    pen.add(box(pw, 0.14, 0.36, 0.06), '#FFFFFF', [x, 0.46, -l / 2 + 0.3], [0, 0, 0], { base: pen.base + 0.46, reach: 0.07, min: 0.5 })
  }
  pen.add(box(w + 0.04, 0.95, 0.1, 0.05), frame, [0, 0, -l / 2 - 0.02])
}

export function nightstand(pen: Pen, lamp = true) {
  pen.foot(0, 0, 0.46, 0.4)
  pen.add(box(0.46, 0.5, 0.4, 0.05), PAL.wood)
  pen.add(box(0.36, 0.02, 0.02, 0.01, 1), PAL.woodDark, [0, 0.33, 0.2])
  if (lamp) {
    const base: ProfilePoint[] = [{ r: 0, y: 0 }]
    arc(base, 0.08, 0.02, 0.02, -90, 0, 3)
    arc(base, 0.06, 0.06, 0.02, 0, 90, 3)
    base.push({ r: 0.02, y: 0.08 }, { r: 0.02, y: 0.22 }, { r: 0, y: 0.22 })
    pen.add(turn(base, 24), PAL.white, [0, 0.5, 0])
    pen.add(shade(), '#FFF3DC', [0, 0.68, 0])
  }
}

/** A drum lamp shade, base on y = 0. */
function shade() {
  const p: ProfilePoint[] = [{ r: 0, y: 0.01 }]
  arc(p, 0.12, 0.012, 0.012, -90, 0, 2)
  arc(p, 0.085, 0.17, 0.012, 0, 90, 2)
  p.push({ r: 0, y: 0.182 })
  return turn(p, 28)
}

export function desk(pen: Pen) {
  pen.foot(0, 0, 1.2, 0.55)
  pen.add(box(1.2, 0.05, 0.55, 0.025), PAL.wood, [0, 0.7, 0])
  for (const x of [-0.54, 0.54]) pen.add(box(0.06, 0.7, 0.5, 0.02, 1), PAL.white, [x, 0, 0])
  // A closed laptop and a mug.
  pen.add(box(0.36, 0.025, 0.25, 0.012), PAL.steel, [-0.15, 0.75, 0.02])
  pen.add(turn([{ r: 0, y: 0 }, { r: 0.04, y: 0 }, { r: 0.04, y: 0.09 }, { r: 0, y: 0.09 }], 18), PAL.brandSoft, [0.32, 0.75, -0.08])
  // The chair, pulled out toward the room.
  const chair = pen.at(0.05, 0.48, Math.PI)
  chair.add(box(0.44, 0.06, 0.42, 0.03), PAL.white, [0, 0.42, 0])
  chair.add(box(0.44, 0.42, 0.06, 0.03), PAL.white, [0, 0.46, 0.18])
  for (const [x, z] of [[-0.18, -0.16], [0.18, -0.16], [-0.18, 0.16], [0.18, 0.16]]) chair.add(box(0.04, 0.42, 0.04, 0.015, 1), PAL.wood, [x, 0, z])
}

export function dresser(pen: Pen, w = 1.0) {
  pen.foot(0, 0, w, 0.45)
  pen.add(box(w, 0.78, 0.45, 0.05), PAL.white)
  for (const y of [0.18, 0.44]) pen.add(box(w - 0.12, 0.02, 0.02, 0.01, 1), PAL.wood, [0, y + 0.1, 0.225])
}

export function rug(pen: Pen, w: number, d: number, color: string) {
  pen.add(box(w, 0.025, d, 0.012), color, [0, 0, 0], [0, 0, 0], { min: 1 })
}

export function plant(pen: Pen, h = 0.9) {
  pen.foot(0, 0, 0.36, 0.36)
  const pot: ProfilePoint[] = [{ r: 0, y: 0 }]
  arc(pot, 0.12, 0.02, 0.02, -90, 0, 3)
  arc(pot, 0.15, 0.27, 0.02, 0, 90, 3)
  pot.push({ r: 0.13, y: 0.29 }, { r: 0, y: 0.27 })
  pen.add(turn(pot, 24), PAL.trim)
  pen.add(ball(0.22, 1.15, 18), PAL.leaf, [0, h * 0.62, 0])
  pen.add(ball(0.15, 1.1, 16), PAL.leaf2, [0.08, h * 0.88, 0.04])
}

export function sofa(pen: Pen, w = 2.1) {
  pen.foot(0, 0, w, 0.9)
  pen.add(box(w, 0.36, 0.9, 0.1), PAL.fabricBlue, [0, 0, 0])
  pen.add(box(w, 0.42, 0.24, 0.1), PAL.fabricBlue, [0, 0.3, -0.33])
  for (const x of [-1, 1]) pen.add(box(0.22, 0.26, 0.9, 0.09), PAL.fabricBlue, [x * (w / 2 - 0.11), 0.3, 0])
  const seat = (w - 0.48) / 2
  for (const x of [-1, 1]) pen.add(box(seat - 0.03, 0.12, 0.62, 0.06), '#B5CDE6', [x * (seat / 2 + 0.005), 0.34, 0.08])
  pen.add(box(0.36, 0.3, 0.12, 0.06), PAL.fabricPeach, [-w / 2 + 0.45, 0.42, -0.18], [-0.25, 0.2, 0])
}

export function tvUnit(pen: Pen) {
  pen.foot(0, 0, 1.6, 0.42)
  pen.add(box(1.6, 0.46, 0.42, 0.05), PAL.wood)
  pen.add(box(1.16, 0.66, 0.06, 0.03), PAL.dark, [0, 0.58, -0.02])
  pen.add(box(0.22, 0.12, 0.16, 0.04), PAL.dark, [0, 0.46, -0.02])
}

/** The Wi-Fi router: a small white box with two antennas and a green light. */
export function router(pen: Pen) {
  pen.add(box(0.26, 0.05, 0.16, 0.02), PAL.white)
  for (const x of [-0.09, 0.09]) pen.add(box(0.025, 0.22, 0.025, 0.012, 1), PAL.white, [x, 0.04, -0.06], [0, 0, x > 0 ? -0.2 : 0.2])
  pen.add(ball(0.012, 1, 8), '#3CCB6A', [0.06, 0.05, 0.08])
}

export function kitchen(pen: Pen, length: number) {
  // A counter run along local -z, cabinets toward +z.
  pen.foot(0, 0, length, 0.62)
  pen.add(box(length, 0.86, 0.6, 0.04), '#E6DFD3', [0, 0, 0])
  pen.add(box(length + 0.04, 0.05, 0.64, 0.02), PAL.stone, [0, 0.86, 0.01])
  for (let i = 0; i < Math.floor(length / 0.6); i++) pen.add(box(0.5, 0.6, 0.02, 0.01, 1), '#CFE6D6', [-length / 2 + 0.3 + i * 0.6, 0.12, 0.3])
  // Sink and hob.
  pen.add(box(0.5, 0.02, 0.36, 0.06), PAL.steel, [length * 0.15, 0.9, 0.02])
  pen.add(box(0.56, 0.02, 0.46, 0.03), PAL.dark, [-length * 0.25, 0.9, 0.02])
  pen.add(box(0.05, 0.22, 0.05, 0.02), PAL.steel, [length * 0.15, 0.9, -0.2])
}

export function fridge(pen: Pen) {
  pen.foot(0, 0, 0.7, 0.66)
  pen.add(box(0.7, 1.85, 0.66, 0.06), '#D3E3DE')
  pen.add(box(0.03, 0.4, 0.03, 0.012), PAL.steel, [0.25, 1.25, 0.34])
  pen.add(box(0.03, 0.3, 0.03, 0.012), PAL.steel, [0.25, 0.65, 0.34])
}

export function island(pen: Pen) {
  pen.foot(0, 0, 1.7, 0.85)
  pen.add(box(1.6, 0.86, 0.75, 0.05), PAL.mint)
  pen.add(box(1.76, 0.05, 0.92, 0.025), PAL.stone, [0, 0.86, 0])
  pen.add(ball(0.11, 0.8, 16), '#FFB547', [0.5, 0.97, -0.1])
  pen.add(ball(0.09, 0.8, 16), '#F59A3B', [0.62, 0.95, 0.04])
  for (const x of [-0.45, 0.35]) stool(pen.at(x, 0.62))
}

function stool(pen: Pen) {
  const p: ProfilePoint[] = [{ r: 0, y: 0 }]
  arc(p, 0.16, 0.02, 0.02, -90, 0, 2)
  p.push({ r: 0.04, y: 0.06 }, { r: 0.035, y: 0.6 })
  arc(p, 0.16, 0.63, 0.03, -90, 90, 4)
  p.push({ r: 0, y: 0.66 })
  pen.add(turn(p, 22), PAL.wood)
}

export function toilet(pen: Pen) {
  pen.foot(0, 0, 0.4, 0.62)
  const bowl: ProfilePoint[] = [{ r: 0, y: 0 }, { r: 0.13, y: 0 }]
  arc(bowl, 0.15, 0.36, 0.05, -60, 90, 4)
  bowl.push({ r: 0, y: 0.41 })
  pen.add(turn(bowl, 24), PAL.white, [0, 0, 0.06], [0, 0, 0])
  pen.add(box(0.4, 0.42, 0.18, 0.05), PAL.white, [0, 0.3, -0.22])
}

export function basin(pen: Pen) {
  pen.foot(0, 0, 0.6, 0.45)
  pen.add(box(0.6, 0.76, 0.45, 0.05), PAL.wood)
  pen.add(box(0.5, 0.1, 0.38, 0.06), PAL.white, [0, 0.76, 0])
  pen.add(box(0.04, 0.16, 0.04, 0.02), PAL.steel, [0, 0.8, -0.15])
}

/** A rounded rectangle centred on the origin, in a shape's plane. */
function roundRect(path: THREE.Shape | THREE.Path, w: number, d: number, r: number) {
  const x = w / 2, y = d / 2
  path.moveTo(-x + r, -y)
  path.lineTo(x - r, -y)
  path.quadraticCurveTo(x, -y, x, -y + r)
  path.lineTo(x, y - r)
  path.quadraticCurveTo(x, y, x - r, y)
  path.lineTo(-x + r, y)
  path.quadraticCurveTo(-x, y, -x, y - r)
  path.lineTo(-x, -y + r)
  path.quadraticCurveTo(-x, -y, -x + r, -y)
}

/** A bathtub: a base, a rounded rim around an opening, and the water just below the rim. */
export function tub(pen: Pen) {
  const W = 1.6, D = 0.75, rim = 0.1
  pen.foot(0, 0, W, D)
  pen.add(box(W, 0.4, D, 0.1), PAL.white)
  const shape = new THREE.Shape()
  roundRect(shape, W, D, 0.16)
  const hole = new THREE.Path()
  roundRect(hole, W - rim * 2, D - rim * 2, 0.12)
  shape.holes.push(hole)
  pen.add(slab(shape, 0.14, 0.035, 10), PAL.white, [0, 0.38, 0])
  pen.add(box(W - rim * 2 + 0.02, 0.06, D - rim * 2 + 0.02, 0.02, 1), '#9EDDE8', [0, 0.42, 0], [0, 0, 0], { min: 1 })
}

/** A straight stair from local z = 0 (bottom) toward -z, `count` steps; white risers, wood treads. */
export function stairs(pen: Pen, width: number, run: number, rise: number, count: number) {
  const tread: Tint = (_p, n) => new THREE.Color(n.y > 0.6 ? PAL.woodDark : PAL.white)
  for (let i = 0; i < count; i++) {
    const h = rise * (i + 1)
    pen.add(box(width, h, run + 0.02, 0.02, 1), tread, [0, 0, -run * (i + 0.5)])
  }
}

/** A rail along local +x of length `l`, posts every 0.5 m. */
export function rail(pen: Pen, l: number) {
  pen.add(box(l, 0.06, 0.07, 0.03, 1), PAL.white, [l / 2, 0.86, 0])
  const n = Math.max(2, Math.round(l / 0.5) + 1)
  for (let i = 0; i < n; i++) pen.add(box(0.05, 0.88, 0.05, 0.02, 1), PAL.white, [(l * i) / (n - 1), 0, 0])
}

export function bench(pen: Pen) {
  pen.foot(0, 0, 1.0, 0.36)
  pen.add(box(1.0, 0.06, 0.36, 0.03), PAL.wood, [0, 0.4, 0])
  pen.add(box(0.94, 0.04, 0.3, 0.02), PAL.wood, [0, 0.12, 0])
  for (const x of [-0.45, 0.45]) pen.add(box(0.06, 0.4, 0.34, 0.02), PAL.white, [x, 0, 0])
}

/* ------------------------------------------------------------ garden */

/** A lollipop tree: a tapered trunk and two soft canopy balls. */
export function tree(pen: Pen, h: number, r: number, seed = 0) {
  const trunk: ProfilePoint[] = [{ r: 0, y: 0 }, { r: 0.13, y: 0 }, { r: 0.07, y: h * 0.6 }, { r: 0, y: h * 0.6 }]
  pen.add(turn(trunk, 16), PAL.trunk)
  pen.add(ball(r, 1.05, 24), seed % 2 ? PAL.leaf2 : PAL.leaf, [0, h * 0.6 + r * 0.7, 0])
  pen.add(ball(r * 0.62, 1.05, 20), seed % 2 ? PAL.leaf : PAL.leaf2, [r * 0.42, h * 0.6 + r * 1.25, r * 0.2])
}

export function bush(pen: Pen, r: number, color = PAL.leaf) {
  pen.add(ball(r, 0.85, 18), color, [0, r * 0.6, 0])
}

export function lounger(pen: Pen) {
  pen.add(box(0.6, 0.24, 1.9, 0.05), PAL.white, [0, 0, 0])
  pen.add(box(0.54, 0.1, 1.3, 0.05), PAL.fabricPeach, [0, 0.22, 0.25])
  // The back, raised toward local -z.
  pen.add(box(0.54, 0.1, 0.66, 0.05), PAL.fabricPeach, [0, 0.42, -0.6], [-0.7, 0, 0])
  pen.add(box(0.36, 0.08, 0.18, 0.04), PAL.white, [0, 0.62, -0.78], [-0.7, 0, 0])
}

export function umbrella(pen: Pen) {
  pen.add(turn([{ r: 0, y: 0 }, { r: 0.18, y: 0 }, { r: 0.18, y: 0.06 }, { r: 0.03, y: 0.08 }, { r: 0.025, y: 2.15 }, { r: 0, y: 2.15 }], 18), PAL.white)
  const canopy: ProfilePoint[] = [{ r: 0, y: 0 }, { r: 1.05, y: 0 }]
  arc(canopy, 1.02, 0.03, 0.03, -90, 90, 3)
  canopy.push({ r: 0.06, y: 0.42 }, { r: 0, y: 0.44 })
  const stripes: Tint = p => new THREE.Color(Math.floor(((Math.atan2(p.z, p.x) / Math.PI + 1) * 4)) % 2 ? PAL.white : PAL.brandSoft)
  pen.add(turn(canopy, 48), stripes, [0, 1.85, 0], [0, 0, 0], { min: 1 })
}

export function picket(pen: Pen, length: number, gapAt?: [number, number]) {
  const n = Math.round(length / 0.22)
  for (let i = 0; i <= n; i++) {
    const x = -length / 2 + (length * i) / n
    if (gapAt && x > gapAt[0] && x < gapAt[1]) continue
    pen.add(box(0.08, 0.62, 0.04, 0.035, 1), PAL.white, [x, 0, 0])
  }
  const runs: [number, number][] = gapAt ? [[-length / 2, gapAt[0]], [gapAt[1], length / 2]] : [[-length / 2, length / 2]]
  for (const [a, b] of runs) for (const y of [0.18, 0.44]) pen.add(box(b - a, 0.05, 0.03, 0.015, 1), PAL.white, [(a + b) / 2, y, -0.03])
}

export function stone(pen: Pen, r: number) {
  pen.add(puck(r, 0.06, 0.025, { segments: 24, steps: 3 }), PAL.stone)
}

export function flowers(pen: Pen, w: number, d: number, seed = 1) {
  pen.add(box(w, 0.12, d, 0.04), '#C9A27F', [0, 0, 0])
  let s = seed
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647)
  const n = Math.round(w * d * 14)
  for (let i = 0; i < n; i++) {
    const x = (rnd() - 0.5) * (w - 0.12)
    const z = (rnd() - 0.5) * (d - 0.12)
    const flower = rnd() > 0.45
    pen.add(ball(flower ? 0.06 : 0.09, 1, 10), flower ? (rnd() > 0.5 ? PAL.brandSoft : '#FFFFFF') : PAL.leaf, [x, 0.14 + (flower ? 0.06 : 0.02), z])
  }
}

export function mailbox(pen: Pen) {
  pen.add(box(0.06, 0.95, 0.06, 0.02, 1), PAL.white)
  pen.add(box(0.22, 0.2, 0.36, 0.08), PAL.brand, [0, 0.92, 0])
}

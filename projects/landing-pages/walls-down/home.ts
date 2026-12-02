import * as THREE from 'three'
import { blobTexture, clay, Kit, puck, slab, soften, type Tint } from './clay'
import type { Floor, RoomId } from './content'
import {
  basin, bed, bench, box, bush, desk, dresser, flowers, fridge, island, kitchen, lounger, mailbox, nightstand, PAL, Pen,
  picket, plant, rail, router, rug, sofa, stairs, stone, toilet, tree, tub, tvUnit, umbrella, type Foot,
} from './parts'
import type { Built } from './stage'

/**
 * The holiday home on its lot, built from code. The floor plan is data: rooms, walls with their
 * openings, and furniture placed on a metre grid. Each wall is one piece of geometry drawn twice:
 * a fixed base clipped below knee height, capped in slate where the cut lands, and the upper part
 * clipped above it, which slides down into the base when the walls drop. A storey peels away as one
 * group, and the roof lifts off on its own.
 *
 * Units are metres. The house's local frame runs x 0 to 8 (left to right) and z 0 to 6 (back to
 * front); the front door faces +z.
 */

/** Height of each storey's finished floor above the lot. */
export const FLOORS: Record<Floor, number> = { ground: 0.2, upper: 2.9 }
const WALL_H = 2.45
const SLAB = 0.25
/** Where the walls are cut, above each storey's floor. */
export const KNEE = 0.55
const T = 0.22
const H = T / 2
/** The house sits toward the back left of the 12 m lot, with the pool in front to the right. */
const HOUSE_AT = new THREE.Vector3(-5.2, 0, -5.2)
const LOT = 12
/** The pool, in lot coordinates: x and z ranges. */
const POOL = { x0: 2.0, x1: 5.4, z0: 2.5, z1: 4.7 }
const DECK = { x0: 0.5, x1: 5.75, z0: 0.95, z1: 5.3 }

type Rect = { x0: number; x1: number; z0: number; z1: number }

type RoomPlan = { id: string; floor: Floor; rects: Rect[]; wall: string; ground: 'wood' | 'tile' | 'kitchen' }

/** Every room, each with its wall colour and floor finish. The first match wins. */
const ROOMS: RoomPlan[] = [
  { id: 'living', floor: 'ground', rects: [{ x0: 3.4, x1: 8, z0: 0, z1: 6 }], wall: PAL.mint, ground: 'kitchen' },
  { id: 'wc', floor: 'ground', rects: [{ x0: 0, x1: 1.9, z0: 0, z1: 2.2 }], wall: '#BFE3E6', ground: 'tile' },
  { id: 'hall', floor: 'ground', rects: [{ x0: 0, x1: 3.4, z0: 0, z1: 6 }], wall: PAL.sandWall, ground: 'wood' },
  { id: 'main', floor: 'upper', rects: [{ x0: 4.4, x1: 8, z0: 2.2, z1: 6 }], wall: PAL.peach, ground: 'wood' },
  { id: 'bath', floor: 'upper', rects: [{ x0: 4.4, x1: 8, z0: 0, z1: 2.2 }], wall: '#BFE3E6', ground: 'tile' },
  { id: 'bed2', floor: 'upper', rects: [{ x0: 0, x1: 3.2, z0: 2.6, z1: 6 }], wall: PAL.powder, ground: 'wood' },
  { id: 'landing', floor: 'upper', rects: [{ x0: 0, x1: 4.4, z0: 0, z1: 6 }], wall: PAL.sandWall, ground: 'wood' },
]

function roomAt(floor: Floor, x: number, z: number) {
  if (x < 0 || x > 8 || z < 0 || z > 6) return null
  return ROOMS.find(r => r.floor === floor && r.rects.some(q => x >= q.x0 && x <= q.x1 && z >= q.z0 && z <= q.z1)) ?? null
}

type Opening = { a: number; b: number; y0: number; y1: number; kind: 'window' | 'door' | 'front' | 'slider' }
/** A wall along x (at z) or along z (at x), from `from` to `to` on its axis. */
type WallPlan = { along: 'x' | 'z'; at: number; from: number; to: number; open?: Opening[] }

const win = (a: number, b: number, y0 = 0.9, y1 = 2.05): Opening => ({ a, b, y0, y1, kind: 'window' })
const door = (a: number, b: number, kind: Opening['kind'] = 'door'): Opening => ({ a, b, y0: 0, y1: 2.1, kind })

const WALLS: Record<Floor, WallPlan[]> = {
  ground: [
    { along: 'x', at: 6, from: -H, to: 8 + H, open: [door(1.3, 2.3, 'front'), win(4.2, 5.5), door(6.0, 7.6, 'slider')] },
    { along: 'x', at: 0, from: -H, to: 8 + H, open: [win(0.6, 1.3, 1.4, 1.95), win(4.8, 6.2, 1.0, 1.95)] },
    { along: 'z', at: 0, from: H, to: 6 - H, open: [win(3.4, 4.6)] },
    { along: 'z', at: 8, from: H, to: 6 - H, open: [win(0.8, 2.0, 1.0, 1.95), win(2.5, 3.3)] },
    { along: 'z', at: 3.4, from: H, to: 6 - H, open: [door(3.4, 4.6)] },
    { along: 'x', at: 2.2, from: H, to: 1.9 - H, open: [door(0.5, 1.3)] },
    { along: 'z', at: 1.9, from: H, to: 2.2 + H },
  ],
  upper: [
    { along: 'x', at: 6, from: -H, to: 8 + H, open: [win(0.9, 2.3), win(5.2, 6.8)] },
    { along: 'x', at: 0, from: -H, to: 8 + H, open: [win(1.0, 1.8, 1.1, 1.95), win(5.6, 6.6, 1.3, 1.95)] },
    { along: 'z', at: 0, from: H, to: 6 - H, open: [win(3.6, 4.8)] },
    { along: 'z', at: 8, from: H, to: 6 - H, open: [win(0.7, 1.5, 1.3, 1.95), win(3.3, 4.8)] },
    { along: 'z', at: 4.4, from: H, to: 6 - H, open: [door(0.9, 1.7), door(4.6, 5.4)] },
    { along: 'x', at: 2.2, from: 4.4 + H, to: 8 - H },
    { along: 'x', at: 2.6, from: H, to: 3.2 + H },
    { along: 'z', at: 3.2, from: 2.6 + H, to: 6 - H, open: [door(3.2, 4.0)] },
  ],
}

/** The stairwell, in house coordinates. */
const WELL = { x0: 1.9, x1: 3.4, z0: 0.3, z1: 2.2 }

const color = (c: string) => new THREE.Color(c)

/** A wall's elevation: a rectangle with door notches along the bottom and window holes. */
function wallShape(length: number, open: Opening[]) {
  const shape = new THREE.Shape()
  shape.moveTo(0, 0)
  for (const o of [...open].filter(o => o.y0 === 0).sort((p, q) => p.a - q.a)) {
    shape.lineTo(o.a, 0)
    shape.lineTo(o.a, o.y1)
    shape.lineTo(o.b, o.y1)
    shape.lineTo(o.b, 0)
  }
  shape.lineTo(length, 0)
  shape.lineTo(length, WALL_H)
  shape.lineTo(0, WALL_H)
  shape.lineTo(0, 0)
  for (const o of open.filter(o => o.y0 > 0)) {
    const hole = new THREE.Path()
    hole.moveTo(o.a, o.y0)
    hole.lineTo(o.a, o.y1)
    hole.lineTo(o.b, o.y1)
    hole.lineTo(o.b, o.y0)
    hole.lineTo(o.a, o.y0)
    shape.holes.push(hole)
  }
  return shape
}

type Wall = {
  /** The upper part, in its storey's frame; it slides down by `drop` as the walls lower. */
  mesh: THREE.Mesh
  /** Centre of the wall on the floor, house coordinates, for the wave's order. */
  centre: THREE.Vector3
  /** 0 standing, 1 fully down. Each wall runs its own slice of the storey's progress. */
  t: number
}

/** Builds one wall, its frames, glass and door leaves, painted, in house coordinates on its storey's floor. */
function buildWall(floor: Floor, plan: WallPlan, y: number) {
  const along = plan.along === 'x'
  const a = along ? new THREE.Vector2(plan.from, plan.at) : new THREE.Vector2(plan.at, plan.from)
  const length = plan.to - plan.from
  // Openings are given on the wall's axis; the shape wants them from its start.
  const open = (plan.open ?? []).map(o => ({ ...o, a: o.a - plan.from, b: o.b - plan.from }))
  const dir = along ? new THREE.Vector2(1, 0) : new THREE.Vector2(0, 1)
  // The wall's local +z points to its left: +z for a wall along x, -x for a wall along z.
  const side = new THREE.Vector2(-dir.y, dir.x)
  const exterior = !roomAt(floor, a.x + dir.x * length / 2 + side.x * 0.3, a.y + dir.y * length / 2 + side.y * 0.3)
    || !roomAt(floor, a.x + dir.x * length / 2 - side.x * 0.3, a.y + dir.y * length / 2 - side.y * 0.3)
  const faceColour = (u: number, s: number) => {
    const p = a.clone().addScaledVector(dir, Math.min(length - 0.05, Math.max(0.05, u))).addScaledVector(side, s * 0.35)
    const room = roomAt(floor, p.x, p.y)
    return room ? room.wall : PAL.facade
  }
  const trim = exterior ? PAL.trim : PAL.white
  const tint: Tint = (p, n) => {
    if (n.z > 0.3) return color(faceColour(p.x, 1))
    if (n.z < -0.3) return color(faceColour(p.x, -1))
    return color(trim)
  }
  const kit = new Kit()
  const bevel = 0.03
  const geometry = new THREE.ExtrudeGeometry(wallShape(length, open), {
    depth: T - bevel * 2, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 2, curveSegments: 1,
  })
  geometry.translate(0, 0, -T / 2 + bevel)
  kit.add(soften(geometry), tint, {}, { base: 0, reach: 0.35, min: 0.74, under: 0.8 })
  // Frames, glass and doors, in the wall's frame.
  const F = 0.06
  const depth = T + 0.05
  for (const o of open) {
    const w = o.b - o.a
    const h = o.y1 - o.y0
    const cx = (o.a + o.b) / 2
    if (o.kind === 'door') continue
    const frameColour = PAL.white
    kit.add(box(w + F, F, depth, 0.02, 1), frameColour, { at: [cx, o.y1 - F / 2, 0] })
    kit.add(box(F, h, depth, 0.02, 1), frameColour, { at: [o.a, o.y0, 0] })
    kit.add(box(F, h, depth, 0.02, 1), frameColour, { at: [o.b, o.y0, 0] })
    if (o.kind === 'window') {
      kit.add(box(w + F, F, depth + 0.06, 0.02, 1), frameColour, { at: [cx, o.y0 - F / 2, 0] })
      kit.add(box(w, h, 0.03, 0.01, 1), PAL.glass, { at: [cx, o.y0, 0] }, { min: 1 })
      // A cross bar on wide windows.
      if (w > 1.05) kit.add(box(0.045, h, 0.07, 0.015, 1), frameColour, { at: [cx, o.y0, 0] })
      kit.add(box(w, 0.045, 0.07, 0.015, 1), frameColour, { at: [cx, o.y0 + h * 0.62, 0] })
    } else if (o.kind === 'slider') {
      for (const k of [-1, 1]) kit.add(box(w / 2 - 0.03, h - 0.06, 0.035, 0.012, 1), PAL.glass, { at: [cx + k * w / 4, 0.02, k * 0.03] }, { min: 1 })
      kit.add(box(0.06, h, 0.11, 0.02, 1), frameColour, { at: [cx, 0, 0] })
    } else if (o.kind === 'front') {
      // The front door, in the brand's coral, with a brass knob and a fanlight-free top.
      kit.add(box(w - 0.04, h - 0.04, 0.07, 0.03), '#E9707F', { at: [cx, 0.01, 0.02] })
      for (const yy of [0.35, 1.15]) kit.add(box(w - 0.32, 0.6, 0.02, 0.02), '#F08B98', { at: [cx, yy, 0.065] })
      kit.add(box(0.07, 0.07, 0.06, 0.03), '#E6B85C', { at: [o.b - 0.17, 1.0, 0.1] })
    }
  }
  const geom = kit.geometry()
  // Into house coordinates: turn so local +x runs along the wall, then move to its start.
  geom.rotateY(along ? 0 : -Math.PI / 2)
  geom.translate(a.x, y, a.y)
  return { geom, length, a, dir, open }
}

/** The slate cap that closes each base at the cut. */
function caps(kit: Kit, plan: ReturnType<typeof buildWall>, y: number) {
  const { a, dir, length, open } = plan
  const doors = open.filter(o => o.y0 === 0).sort((p, q) => p.a - q.a)
  let start = 0
  const runs: [number, number][] = []
  for (const d of doors) {
    runs.push([start, d.a])
    start = d.b
  }
  runs.push([start, length])
  for (const [u0, u1] of runs) {
    if (u1 - u0 < 0.02) continue
    const mid = a.clone().addScaledVector(dir, (u0 + u1) / 2)
    // Inset a little, so the cap never shows as a line on the wall's faces while the walls stand.
    const g = box(u1 - u0 - 0.004, 0.028, T - 0.012, 0.006, 1)
    if (dir.y) g.rotateY(Math.PI / 2)
    g.translate(mid.x, y + KNEE - 0.0285, mid.y)
    kit.add(g, PAL.slate, {}, { min: 1 })
  }
}

/**
 * Soft occlusion drawn as canvas shadows at a quarter of the target's resolution, then scaled over
 * it: blurred shadows are low-frequency, and a full-size `shadowBlur` is slow on a phone. Each shape
 * is drawn far off the canvas so only its shadow lands.
 */
function softLayer(target: CanvasRenderingContext2D, w: number, h: number, shapes: { blur: number; color: string; draw(c: CanvasRenderingContext2D): void }[], down = 4) {
  const layer = document.createElement('canvas')
  layer.width = Math.ceil(w / down)
  layer.height = Math.ceil(h / down)
  const c = layer.getContext('2d')!
  // Shadow offset and blur are in canvas pixels and ignore the transform.
  const away = layer.width * 4
  c.shadowOffsetX = away
  c.fillStyle = '#000'
  for (const s of shapes) {
    c.save()
    c.shadowBlur = s.blur / down
    c.shadowColor = s.color
    c.setTransform(1 / down, 0, 0, 1 / down, -away, 0)
    s.draw(c)
    c.restore()
  }
  target.imageSmoothingQuality = 'high'
  target.drawImage(layer, 0, 0, w, h)
}

/** A canvas texture for a floor: finishes, plank or tile lines, and soft occlusion where walls and furniture stand. */
function floorTexture(floor: Floor, feet: Foot[], ppm = 64) {
  const W = 8.4
  const D = 6.4
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(W * ppm)
  canvas.height = Math.round(D * ppm)
  const ctx = canvas.getContext('2d')!
  const X = (x: number) => (x + 0.2) * ppm
  const Z = (z: number) => (z + 0.2) * ppm
  ctx.fillStyle = PAL.stone
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  for (const room of [...ROOMS].reverse()) {
    if (room.floor !== floor) continue
    for (const r of room.rects) {
      const x = X(r.x0), z = Z(r.z0), w = (r.x1 - r.x0) * ppm, d = (r.z1 - r.z0) * ppm
      const wood = room.id === 'main' || room.id === 'bed2' ? '#DDB78C' : PAL.wood
      ctx.fillStyle = room.ground === 'tile' ? '#BCD0D8' : wood
      ctx.fillRect(x, z, w, d)
      ctx.save()
      ctx.beginPath()
      ctx.rect(x, z, w, d)
      ctx.clip()
      if (room.ground === 'tile') {
        ctx.strokeStyle = 'rgba(80,115,130,0.35)'
        ctx.lineWidth = 1.5
        for (let i = 0; i < w; i += ppm * 0.4) { ctx.beginPath(); ctx.moveTo(x + i, z); ctx.lineTo(x + i, z + d); ctx.stroke() }
        for (let i = 0; i < d; i += ppm * 0.4) { ctx.beginPath(); ctx.moveTo(x, z + i); ctx.lineTo(x + w, z + i); ctx.stroke() }
      } else {
        // Planks along x, with staggered joints.
        ctx.strokeStyle = 'rgba(140,95,55,0.22)'
        ctx.lineWidth = 1.5
        const pw = ppm * 0.18
        for (let i = 0, k = 0; i < d; i += pw, k++) {
          ctx.beginPath(); ctx.moveTo(x, z + i); ctx.lineTo(x + w, z + i); ctx.stroke()
          for (let j = (k % 3) * ppm * 0.55; j < w; j += ppm * 1.6) { ctx.beginPath(); ctx.moveTo(x + j, z + i); ctx.lineTo(x + j, z + i + pw); ctx.stroke() }
        }
        if (room.ground === 'kitchen') {
          // The kitchen end of the open plan is tiled.
          ctx.fillStyle = '#D8CAB6'
          ctx.fillRect(x, z, w, 2.3 * ppm)
          ctx.strokeStyle = 'rgba(120,95,65,0.32)'
          for (let i = 0; i < w; i += ppm * 0.5) { ctx.beginPath(); ctx.moveTo(x + i, z); ctx.lineTo(x + i, z + 2.3 * ppm); ctx.stroke() }
          for (let i = 0; i < 2.3 * ppm; i += ppm * 0.5) { ctx.beginPath(); ctx.moveTo(x, z + i); ctx.lineTo(x + w, z + i); ctx.stroke() }
        }
      }
      ctx.restore()
    }
  }
  // Occlusion: a soft dark band along every wall and under every piece of furniture.
  softLayer(ctx, canvas.width, canvas.height, [
    ...WALLS[floor].map(w => ({
      blur: ppm * 0.45, color: 'rgba(60,45,30,0.55)',
      draw: (c: CanvasRenderingContext2D) => {
        if (w.along === 'x') c.fillRect(X(w.from), Z(w.at - H), (w.to - w.from) * ppm, T * ppm)
        else c.fillRect(X(w.at - H), Z(w.from), T * ppm, (w.to - w.from) * ppm)
      },
    })),
    ...feet.map(f => ({
      blur: ppm * 0.22, color: 'rgba(60,45,30,0.4)',
      draw: (c: CanvasRenderingContext2D) => {
        c.translate(X(f.x), Z(f.z))
        c.rotate(-f.rot)
        c.fillRect((-f.w / 2) * ppm, (-f.d / 2) * ppm, f.w * ppm, f.d * ppm)
      },
    })),
  ])
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 4
  return texture
}

/** A flat plane over [x0, x1] × [z0, z1] (optionally with a hole), with UVs matching a texture laid over `uv`. */
function plane(r: Rect, uv: Rect, hole?: Rect, radius = 0) {
  const shape = new THREE.Shape()
  const rr = (s: THREE.Shape | THREE.Path, q: Rect, rad: number) => {
    // A rounded rectangle in the shape's plane, where shape y = -z.
    s.moveTo(q.x0 + rad, -q.z0)
    s.lineTo(q.x1 - rad, -q.z0)
    if (rad) s.quadraticCurveTo(q.x1, -q.z0, q.x1, -q.z0 - rad)
    s.lineTo(q.x1, -q.z1 + rad)
    if (rad) s.quadraticCurveTo(q.x1, -q.z1, q.x1 - rad, -q.z1)
    s.lineTo(q.x0 + rad, -q.z1)
    if (rad) s.quadraticCurveTo(q.x0, -q.z1, q.x0, -q.z1 + rad)
    s.lineTo(q.x0, -q.z0 - rad)
    if (rad) s.quadraticCurveTo(q.x0, -q.z0, q.x0 + rad, -q.z0)
  }
  rr(shape, r, radius)
  if (hole) {
    const h = new THREE.Path()
    rr(h, hole, 0.12)
    shape.holes.push(h)
  }
  const g = new THREE.ShapeGeometry(shape, 8)
  g.rotateX(-Math.PI / 2)
  const pos = g.getAttribute('position') as THREE.BufferAttribute
  const uvs = new Float32Array(pos.count * 2)
  for (let i = 0; i < pos.count; i++) {
    uvs[i * 2] = (pos.getX(i) - uv.x0) / (uv.x1 - uv.x0)
    uvs[i * 2 + 1] = 1 - (pos.getZ(i) - uv.z0) / (uv.z1 - uv.z0)
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2))
  return g
}

/** The lawn: a mown checker of metre tiles, with occlusion around everything that stands on it. */
function lawnTexture(ppm = 56) {
  const size = Math.round(LOT * ppm)
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')!
  const P = (v: number) => (v + LOT / 2) * ppm
  for (let i = 0; i < LOT; i++) for (let j = 0; j < LOT; j++) {
    ctx.fillStyle = (i + j) % 2 ? PAL.lawn : PAL.lawn2
    ctx.fillRect(i * ppm, j * ppm, ppm, ppm)
  }
  const hx = HOUSE_AT.x, hz = HOUSE_AT.z
  const blot = (blur: number, alpha: number, draw: (c: CanvasRenderingContext2D) => void) => ({ blur: blur * ppm, color: `rgba(40,70,25,${alpha})`, draw })
  softLayer(ctx, size, size, [
    blot(0.55, 0.55, c => c.fillRect(P(hx - 0.25), P(hz - 0.25), 8.5 * ppm, 6.5 * ppm)),
    blot(0.3, 0.45, c => c.fillRect(P(DECK.x0), P(DECK.z0), (DECK.x1 - DECK.x0) * ppm, (DECK.z1 - DECK.z0) * ppm)),
    blot(0.35, 0.4, c => c.fillRect(P(-6), P(-5.95), 12 * ppm, 0.8 * ppm)),
    ...TREES.map(([x, z, r]) => blot(0.3, 0.45, c => { c.beginPath(); c.arc(P(x), P(z), r * 0.5 * ppm, 0, Math.PI * 2); c.fill() })),
    blot(0.18, 0.35, c => c.fillRect(P(-5.95), P(5.82), 11.9 * ppm, 0.1 * ppm)),
  ])
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 4
  return texture
}

/** Trees on the lot: x, z, canopy radius, height. */
const TREES: [number, number, number, number][] = [[-5.0, 4.3, 0.95, 2.3], [4.6, -4.4, 1.15, 2.7], [5.15, 0.2, 0.8, 2.0]]

type Storey = {
  floor: Floor
  group: THREE.Group
  walls: Wall[]
  base: THREE.Mesh
  /** Clipping planes in the storey's own frame, and the world-space copies the materials use. */
  local: { base: THREE.Plane; upper: THREE.Plane }
  planes: { base: THREE.Plane; upper: THREE.Plane }
}

export type Room = {
  id: RoomId
  floor: Floor | 'lot'
  rect: Rect
  /** Floor height of the room, house coordinates for rooms and lot coordinates for the pool. */
  y: number
  ring: THREE.Mesh
  furniture: THREE.Mesh | null
  /** An invisible box over the room's floor, for taps. */
  pick: THREE.Mesh
}

/** Everything about the home's look that the page animates. */
export type Pose = {
  /** Per storey, 0 standing to 1 down. */
  walls: Record<Floor, number>
  /** The roof: 0 on, 1 lifted off and gone. */
  roof: number
  /** The upper storey: 0 in place, 1 peeled off and gone. */
  peel: number
  /** The lit room and how lit it is (0 to 1). */
  lit: RoomId | null
  glow: number
  /** The selection ring: which room, and how grown (0 to 1). */
  ring: RoomId | null
  ringGrow: number
  /** The opening: the plinth rises (0 to 1), the house drops onto it and squashes. */
  intro: { plinth: number; drop: number; squash: number; props: number }
  /** The picked room's furniture hops: a stretch upward that springs back (0 rest). */
  hop: number
}

const clamp01 = (x: number) => Math.min(1, Math.max(0, x))
const easeOut = (x: number) => 1 - (1 - x) * (1 - x)
/** Back-in: a little wind-up before it goes. */
const backIn = (x: number, s = 1.7) => x * x * ((s + 1) * x - s)
const backOut = (x: number, s = 1.7) => 1 + (s + 1) * Math.pow(x - 1, 3) + s * Math.pow(x - 1, 2)

export class Home implements Built {
  readonly root = new THREE.Group()
  radius = 9
  centre = 1.5
  focus = new THREE.Vector3(0, 1.5, 0)
  readonly sun = { yaw: -22, elevation: 55, centre: new THREE.Vector3(0, 0, 0), radius: 9.2 }
  readonly footprint = 7.2
  /** QA: milliseconds from the start of the build to the end of each phase. */
  readonly buildTimes: Record<string, number> = {}
  readonly house = new THREE.Group()
  readonly storeys = {} as Record<Floor, Storey>
  readonly roof = new THREE.Group()
  readonly lot = new THREE.Group()
  readonly rooms = {} as Record<RoomId, Room>
  readonly pose: Pose = {
    walls: { ground: 0, upper: 0 }, roof: 0, peel: 0, lit: null, glow: 0, ring: null, ringGrow: 0,
    intro: { plinth: 1, drop: 0, squash: 0, props: 2 }, hop: 0,
  }
  /** Garden props that pop in during the opening, each with its own spot. */
  private readonly props: { object: THREE.Object3D; delay: number }[] = []
  private readonly glowSpot: THREE.Mesh
  private readonly glowTexture = blobTexture(128)
  private readonly roomMaterials = new Map<RoomId, THREE.MeshPhysicalMaterial>()

  constructor() {
    this.root.add(this.lot)
    this.house.position.copy(HOUSE_AT)
    this.lot.add(this.house)
    const t0 = performance.now()
    const lap = (name: string) => { this.buildTimes[name] = Math.round(performance.now() - t0) }
    this.buildLot()
    lap('lot')
    for (const floor of ['ground', 'upper'] as Floor[]) this.buildStorey(floor)
    lap('storeys')
    this.buildRoof()
    lap('roof')
    this.buildFurniture()
    lap('furniture')
    this.buildRooms()
    lap('rooms')
    this.glowSpot = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: this.glowTexture, color: '#FFC98A', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }))
    this.glowSpot.rotation.x = -Math.PI / 2
    this.glowSpot.userData.flat = true
    this.glowSpot.renderOrder = 2
    this.root.add(this.glowSpot)
    this.apply()
  }

  /* ------------------------------------------------------------ the lot */

  private buildLot() {
    const kit = new Kit()
    // The plinth: a thick rounded slab with the pool cut into it; the pool's sides are tiled.
    const shape = new THREE.Shape()
    const r = 0.7
    const L = LOT / 2
    shape.moveTo(-L + r, -L)
    shape.lineTo(L - r, -L)
    shape.quadraticCurveTo(L, -L, L, -L + r)
    shape.lineTo(L, L - r)
    shape.quadraticCurveTo(L, L, L - r, L)
    shape.lineTo(-L + r, L)
    shape.quadraticCurveTo(-L, L, -L, L - r)
    shape.lineTo(-L, -L + r)
    shape.quadraticCurveTo(-L, -L, -L + r, -L)
    const hole = new THREE.Path()
    hole.moveTo(POOL.x0, -POOL.z0)
    hole.lineTo(POOL.x0, -POOL.z1)
    hole.lineTo(POOL.x1, -POOL.z1)
    hole.lineTo(POOL.x1, -POOL.z0)
    hole.lineTo(POOL.x0, -POOL.z0)
    shape.holes.push(hole)
    const plinth = slab(shape, 0.7, 0.14, 24)
    const inPool = (p: THREE.Vector3) => p.x > POOL.x0 - 0.2 && p.x < POOL.x1 + 0.2 && p.z > POOL.z0 - 0.2 && p.z < POOL.z1 + 0.2
    kit.add(plinth, (p, n) => color(inPool(p) ? PAL.poolTile : n.y > 0.5 && p.y > 0.6 ? PAL.lawn : '#DDB98F'), { at: [0, -0.7, 0] }, { base: -0.7, reach: 0.3, min: 0.85 })
    // The pool floor, and a deck around the pool with planks and a stone coping.
    kit.add(box(POOL.x1 - POOL.x0, 0.05, POOL.z1 - POOL.z0, 0.02), PAL.poolTile, { at: [(POOL.x0 + POOL.x1) / 2, -0.62, (POOL.z0 + POOL.z1) / 2] }, { min: 1 })
    const lot = new Kit()
    const planks = Math.round((DECK.z1 - DECK.z0) / 0.2)
    for (let i = 0; i < planks; i++) {
      const z0 = DECK.z0 + i * 0.2
      const z1 = z0 + 0.185
      // Each plank row is split around the pool.
      const runs: [number, number][] = z1 > POOL.z0 && z0 < POOL.z1 ? [[DECK.x0, POOL.x0], [POOL.x1, DECK.x1]] : [[DECK.x0, DECK.x1]]
      for (const [a, b] of runs) if (b - a > 0.05) lot.add(box(b - a, 0.07, 0.185, 0.02, 1), i % 3 ? PAL.wood : '#D3AC80', { at: [(a + b) / 2, 0, (z0 + z1) / 2] }, { base: 0, reach: 0.05, min: 0.8 })
    }
    const coping = 0.2
    const cx = (POOL.x0 + POOL.x1) / 2
    const cz = (POOL.z0 + POOL.z1) / 2
    lot.add(box(POOL.x1 - POOL.x0 + coping * 2, 0.1, coping, 0.04), PAL.white, { at: [cx, 0.02, POOL.z0 - coping / 2] })
    lot.add(box(POOL.x1 - POOL.x0 + coping * 2, 0.1, coping, 0.04), PAL.white, { at: [cx, 0.02, POOL.z1 + coping / 2] })
    lot.add(box(coping, 0.1, POOL.z1 - POOL.z0, 0.04), PAL.white, { at: [POOL.x0 - coping / 2, 0.02, cz] })
    lot.add(box(coping, 0.1, POOL.z1 - POOL.z0, 0.04), PAL.white, { at: [POOL.x1 + coping / 2, 0.02, cz] })
    // Pool steps at the near-left corner.
    for (let i = 0; i < 3; i++) lot.add(box(0.8, 0.18, 0.3 - i * 0.0, 0.03), PAL.poolTile, { at: [POOL.x0 + 0.42, -0.6 + i * 0.18, POOL.z1 - 0.15 - i * 0.3] }, { min: 1 })
    // A hedge along the back, a front fence with a gate gap, stepping stones to the door.
    lot.add(box(11.4, 0.9, 0.5, 0.22), PAL.hedge, { at: [0, 0, -5.62] }, { base: 0, reach: 0.4, min: 0.7 })
    const doorX = HOUSE_AT.x + 1.8
    const fence = new Pen(lot, new THREE.Vector3(0, 0, 5.78))
    picket(fence, 11.5, [doorX - 0.6, doorX + 0.6])
    for (let i = 0; i < 5; i++) stone(new Pen(lot, new THREE.Vector3(doorX + (i % 2 ? 0.12 : -0.1), 0, 1.85 + i * 0.8)), 0.3)
    lot.add(box(1.2, 0.12, 0.5, 0.04), PAL.stone, { at: [doorX, 0, HOUSE_AT.z + 6.4] })
    // Flower beds under the front windows, in the brand's soft pink.
    flowers(new Pen(lot, new THREE.Vector3(HOUSE_AT.x + 0.6, 0, HOUSE_AT.z + 6.5)), 0.9, 0.45, 7)
    flowers(new Pen(lot, new THREE.Vector3(HOUSE_AT.x + 4.85, 0, HOUSE_AT.z + 6.5)), 1.5, 0.45, 11)
    mailbox(new Pen(lot, new THREE.Vector3(doorX + 0.9, 0, 5.5), 0.3))
    for (const [x, z] of [[-5.5, 1.5], [5.5, 5.2], [-4.6, 5.3], [3.4, -4.9]]) bush(new Pen(lot, new THREE.Vector3(x, 0, z)), 0.38, PAL.hedge)
    this.lot.add(kit.build())
    this.lot.add(lot.build())
    // The lawn, textured, over the plinth's top.
    const lawn = new THREE.Mesh(
      plane({ x0: -L + 0.14, x1: L - 0.14, z0: -L + 0.14, z1: L - 0.14 }, { x0: -L, x1: L, z0: -L, z1: L }, { x0: POOL.x0, x1: POOL.x1, z0: POOL.z0, z1: POOL.z1 }, 0.6),
      Object.assign(clay('#ffffff', { roughness: 0.9, clearcoat: 0, sheen: 0.4 }), { map: lawnTexture() }),
    )
    lawn.position.y = 0.002
    lawn.receiveShadow = true
    lawn.userData.noCast = true
    this.lot.add(lawn)
    // The water: a satin aqua plane that catches the sky.
    const water = new THREE.Mesh(
      plane({ x0: POOL.x0 + 0.02, x1: POOL.x1 - 0.02, z0: POOL.z0 + 0.02, z1: POOL.z1 - 0.02 }, { x0: 0, x1: 1, z0: 0, z1: 1 }),
      new THREE.MeshPhysicalMaterial({ color: PAL.pool, roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.08, transparent: true, opacity: 0.88, specularIntensity: 1 }),
    )
    water.position.y = -0.1
    water.userData.noCast = true
    this.lot.add(water)
    // Props that pop in during the opening: trees, loungers and the umbrella.
    TREES.forEach(([x, z, r, h], i) => {
      const k = new Kit()
      tree(new Pen(k, new THREE.Vector3(0, 0, 0)), h, r, i)
      this.prop(k.build(), x, z, 0.62 + [0.0, 0.18, 0.1][i])
    })
    for (const [i, x] of [0.83, 1.46].entries()) {
      const k = new Kit()
      lounger(new Pen(k, new THREE.Vector3(0, 0.07, 0)))
      this.prop(k.build(), x, (POOL.z0 + POOL.z1) / 2 + 0.05, 0.8 + i * 0.07)
    }
    const k = new Kit()
    umbrella(new Pen(k, new THREE.Vector3(0, 0.07, 0)))
    this.prop(k.build(), 1.22, POOL.z0 - 0.5, 0.95)
  }

  private prop(object: THREE.Object3D, x: number, z: number, delay: number) {
    const holder = new THREE.Group()
    holder.position.set(x, 0, z)
    holder.add(object)
    this.lot.add(holder)
    this.props.push({ object: holder, delay })
  }

  /* ------------------------------------------------------------ storeys */

  private buildStorey(floor: Floor) {
    const y = FLOORS[floor]
    const group = new THREE.Group()
    this.house.add(group)
    const local = {
      base: new THREE.Plane(new THREE.Vector3(0, -1, 0), y + KNEE),
      upper: new THREE.Plane(new THREE.Vector3(0, 1, 0), -(y + KNEE)),
    }
    const planes = { base: local.base.clone(), upper: local.upper.clone() }
    const baseMat = clay('#ffffff', { vertexColors: true, clip: [planes.base] })
    const upperMat = clay('#ffffff', { vertexColors: true, clip: [planes.upper] })
    const baseKit = new Kit()
    const walls: Wall[] = []
    for (const plan of WALLS[floor]) {
      const built = buildWall(floor, plan, y)
      const mesh = new THREE.Mesh(built.geom, upperMat)
      group.add(mesh)
      const mid = built.a.clone().addScaledVector(built.dir, built.length / 2)
      walls.push({ mesh, centre: new THREE.Vector3(mid.x, y, mid.y), t: 0 })
      caps(baseKit, built, y)
    }
    const base = new THREE.Mesh(this.mergeKeepingColours(walls.map(w => w.mesh.geometry), baseKit), baseMat)
    group.add(base)
    // The floor slab and the finished floor over it.
    if (floor === 'ground') {
      const k = new Kit()
      k.add(box(8.5, 0.2, 6.5, 0.05), PAL.stone, { at: [4, 0, 3] }, { base: 0, reach: 0.12, min: 0.8 })
      group.add(k.build())
    } else {
      const s = new THREE.Shape()
      s.moveTo(-H, H); s.lineTo(8 + H, H); s.lineTo(8 + H, -6 - H); s.lineTo(-H, -6 - H); s.lineTo(-H, H)
      const well = new THREE.Path()
      well.moveTo(WELL.x0, -WELL.z0); well.lineTo(WELL.x0, -WELL.z1); well.lineTo(WELL.x1, -WELL.z1); well.lineTo(WELL.x1, -WELL.z0); well.lineTo(WELL.x0, -WELL.z0)
      s.holes.push(well)
      const k = new Kit()
      k.add(slab(s, SLAB, 0.03, 4), PAL.trim, { at: [0, y - SLAB, 0] }, { min: 1 })
      group.add(k.build())
    }
    this.storeys[floor] = { floor, group, walls, base, local, planes }
  }

  /** Merges painted wall geometries (keeping their colours) with the kit's caps. */
  private mergeKeepingColours(geoms: THREE.BufferGeometry[], caps: Kit) {
    // The kit repainted the walls white; rebuild the base from the walls' own painted geometry plus the caps.
    const capGeom = caps.geometry()
    const parts = [...geoms.map(g => g.clone()), capGeom]
    const all = parts.map(g => (g.index ? g.toNonIndexed() : g))
    all.forEach(g => { g.deleteAttribute('uv') })
    const merged = mergeAll(all)
    return merged
  }

  /* ------------------------------------------------------------ roof */

  private buildRoof() {
    const kit = new Kit()
    const top = FLOORS.upper + WALL_H
    const pitch = THREE.MathUtils.degToRad(32)
    const over = 0.35
    const half = 3 + H + over
    const rise = (3 + H) * Math.tan(pitch)
    const len = half / Math.cos(pitch) + 0.08
    const width = 8 + T + over * 2
    for (const s of [-1, 1]) {
      // A slope from the eave up to the ridge; s = -1 is the back slope.
      const g = box(width, 0.16, len, 0.05).translate(0, -0.08, 0)
      g.rotateX(s * pitch)
      const cz = 3 + s * (half / 2 - 0.02)
      const cy = top + rise - (half / 2) * Math.tan(pitch) + 0.09
      kit.add(g, PAL.slate, { at: [4, cy, cz] }, { min: 1 })
      // Shingle courses: thin ribs across the slope.
      for (let i = 1; i <= 4; i++) {
        const t = i / 5
        const rib = box(width - 0.02, 0.035, 0.07, 0.015, 1)
        rib.rotateX(s * pitch)
        const zz = 3 + s * half * (1 - t)
        const yy = top + rise - half * (1 - t) * Math.tan(pitch) + 0.175
        kit.add(rib, PAL.slateDark, { at: [4, yy, zz] }, { min: 1 })
      }
      // The white fascia along the eave.
      kit.add(box(width + 0.02, 0.12, 0.08, 0.03), PAL.white, { at: [4, top - over * Math.tan(pitch) - 0.08, 3 + s * (half - 0.02)] })
    }
    kit.add(box(width + 0.04, 0.12, 0.26, 0.06), PAL.slateDark, { at: [4, top + rise + 0.12, 3] })
    // The gable ends, in the facade's cream with a round attic vent.
    for (const x of [0, 8]) {
      const tri = new THREE.Shape()
      tri.moveTo(-H - 0.02, 0)
      tri.lineTo(6 + H + 0.02, 0)
      tri.lineTo(3, rise + 0.04)
      tri.lineTo(-H - 0.02, 0)
      const g = new THREE.ExtrudeGeometry(tri, { depth: T - 0.04, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.02, bevelOffset: -0.02, bevelSegments: 2 })
      g.translate(0, 0, -T / 2 + 0.02)
      g.rotateY(-Math.PI / 2)
      kit.add(soften(g), PAL.facade, { at: [x, top, 0] }, { min: 1 })
      const vent = puck(0.24, 0.06, 0.025, { segments: 24, steps: 3 })
      vent.rotateZ((x ? 1 : -1) * Math.PI / 2)
      kit.add(vent, PAL.white, { at: [x + (x ? H : -H), top + rise * 0.45, 3] })
    }
    // A chimney stack on the back slope.
    kit.add(box(0.55, 1.6, 0.55, 0.06), PAL.facade, { at: [6.3, top + rise * 0.45, 1.5] })
    kit.add(box(0.65, 0.1, 0.65, 0.04), PAL.slateDark, { at: [6.3, top + rise * 0.45 + 1.6, 1.5] })
    const mesh = kit.build()
    this.roof.add(mesh)
    this.house.add(this.roof)
  }

  /* ------------------------------------------------------------ furniture */

  private buildFurniture() {
    const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)
    const feet: Record<Floor, Foot[]> = { ground: [], upper: [] }
    const room = (id: RoomId | 'hall' | 'wc' | 'landing', floor: Floor, draw: (pen: (x: number, z: number, rot?: number) => Pen) => void) => {
      const kit = new Kit()
      draw((x, z, rot = 0) => new Pen(kit, v(x, FLOORS[floor], z), rot, FLOORS[floor], feet[floor]))
      if (kit.empty) return
      const mesh = kit.build()
      this.storeys[floor].group.add(mesh)
      if (id === 'main' || id === 'bed2' || id === 'living' || id === 'bath' || id === 'pool') {
        this.roomMaterials.set(id, mesh.material as THREE.MeshPhysicalMaterial)
        this.furniture.set(id, mesh)
      }
    }
    // Kitchen and living: the counter on the back wall, the fridge, the island, a sofa facing the TV and the router.
    room('living', 'ground', p => {
      kitchen(p(6.05, H + 0.31, 0), 3.6)
      fridge(p(3.4 + H + 0.36, H + 0.36))
      island(p(5.6, 1.75))
      rug(p(5.6, 4.35), 2.6, 1.9, '#E6CFAE')
      sofa(p(4.75, 4.35, Math.PI / 2), 2.1)
      tvUnit(p(8 - H - 0.24, 4.35, -Math.PI / 2))
      router(p(8 - H - 0.24, 3.85, -Math.PI / 2).at(0, 0, 0, 0.46))
      plant(p(7.55, 5.55), 1.0)
      plant(p(3.85, 5.55), 0.8)
    })
    // The stair is its own mesh: with the ground floor cut away it is cut too, a little above the walls.
    {
      const kit = new Kit()
      stairs(new Pen(kit, v(2.65, FLOORS.ground, WELL.z1), 0, FLOORS.ground, feet.ground), 1.42, (WELL.z1 - WELL.z0 + 0.3) / 12, (FLOORS.upper - FLOORS.ground) / 12, 12)
      const mesh = new THREE.Mesh(kit.geometry(), clay('#ffffff', { vertexColors: true, clip: [this.stairCut.world] }))
      this.storeys.ground.group.add(mesh)
    }
    room('hall', 'ground', p => {
      bench(p(0.75, 5.5, 0))
      plant(p(2.95, 5.55), 0.85)
      rug(p(1.7, 4.0), 1.2, 2.2, '#D9BF9F')
    })
    room('wc', 'ground', p => {
      toilet(p(0.5, H + 0.32))
      basin(p(1.4, H + 0.25))
    })
    // The main bedroom: a queen bed against the bath wall, nightstands with lamps, a desk under the front window.
    room('main', 'upper', p => {
      rug(p(6.2, 3.7), 2.4, 1.8, '#EDCBBD')
      bed(p(6.2, 2.2 + H + 1.02), 1.6, 2.04, { blanket: PAL.fabricPeach })
      nightstand(p(5.05, 2.2 + H + 0.22))
      nightstand(p(7.4, 2.2 + H + 0.22))
      desk(p(6.0, 6 - H - 0.3, Math.PI))
      dresser(p(4.4 + H + 0.24, 3.0, Math.PI / 2), 1.0)
      plant(p(7.6, 5.6), 0.9)
    })
    room('bed2', 'upper', p => {
      bed(p(0.75, 2.6 + H + 1.0), 0.95, 1.96, { blanket: PAL.fabricBlue, pillows: 1 })
      nightstand(p(1.55, 2.6 + H + 0.22))
      bed(p(2.35, 2.6 + H + 1.0), 0.95, 1.96, { blanket: PAL.fabricMint, pillows: 1 })
      rug(p(1.55, 4.75), 2.0, 1.2, '#C8D8EC')
    })
    room('bath', 'upper', p => {
      tub(p(6.9, H + 0.4))
      basin(p(5.0, 2.2 - H - 0.25, Math.PI))
      toilet(p(7.6, 1.75, -Math.PI / 2))
      plant(p(4.85, 0.45), 0.6)
    })
    room('landing', 'upper', p => {
      rail(p(WELL.x0, WELL.z1), WELL.x1 - WELL.x0)
      rail(p(WELL.x0, WELL.z0 + 0.6, -Math.PI / 2), WELL.z1 - WELL.z0 - 0.6)
      rail(p(WELL.x1, WELL.z0 + 0.6, -Math.PI / 2), WELL.z1 - WELL.z0 - 0.6)
      plant(p(3.85, 5.5), 0.9)
    })
    // Floors: each storey's finished floor, textured with its rooms and soft occlusion.
    for (const floor of ['ground', 'upper'] as Floor[]) {
      const y = FLOORS[floor]
      const uv = { x0: -0.2, x1: 8.2, z0: -0.2, z1: 6.2 }
      const g2 = plane({ x0: H, x1: 8 - H, z0: H, z1: 6 - H }, uv, floor === 'upper' ? WELL : undefined)
      const mesh = new THREE.Mesh(g2, Object.assign(clay('#ffffff', { roughness: 0.6, clearcoat: 0.1 }), { map: floorTexture(floor, feet[floor]) }))
      mesh.position.y = y + 0.002
      mesh.receiveShadow = true
      mesh.userData.noCast = true
      this.storeys[floor].group.add(mesh)
    }
  }

  private readonly furniture = new Map<RoomId, THREE.Mesh>()
  /** Cuts the stair as the ground floor's walls go down: no cut while they stand, about a metre up once down. */
  private readonly stairCut = { local: new THREE.Plane(new THREE.Vector3(0, -1, 0), 99), world: new THREE.Plane() }

  /* ------------------------------------------------------------ rooms */

  private buildRooms() {
    const rect = (id: string) => ROOMS.find(r => r.id === id)!.rects[0]
    const make = (id: RoomId, floor: Floor | 'lot', r: Rect, y: number, parent: THREE.Object3D) => {
      // In the house the ring runs along the room's walls on top of the cut, where no furniture or wall can hide it.
      const band = 0.15
      const inHouse = floor !== 'lot'
      const geometry = inHouse ? ringGeometry(r.x1 - r.x0 + band, r.z1 - r.z0 + band, band, 0.14) : ringGeometry(r.x1 - r.x0, r.z1 - r.z0, 0.09, 0.35)
      // Drawn over everything (furniture taller than the cut would hide its far side), like a selection overlay.
      const ring = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color: PAL.brand, toneMapped: false, depthTest: false, depthWrite: false, transparent: true }))
      ring.renderOrder = 10
      ring.position.set((r.x0 + r.x1) / 2, y + (inHouse ? KNEE + 0.004 : 0.012), (r.z0 + r.z1) / 2)
      ring.userData.flat = true
      ring.visible = false
      parent.add(ring)
      const pick = new THREE.Mesh(new THREE.BoxGeometry(r.x1 - r.x0, KNEE + 0.1, r.z1 - r.z0), new THREE.MeshBasicMaterial())
      pick.position.set((r.x0 + r.x1) / 2, y + (KNEE + 0.1) / 2, (r.z0 + r.z1) / 2)
      pick.visible = false
      pick.userData = { flat: true, room: id }
      parent.add(pick)
      this.rooms[id] = { id, floor, rect: r, y, ring, furniture: this.furniture.get(id) ?? null, pick }
    }
    make('main', 'upper', rect('main'), FLOORS.upper, this.storeys.upper.group)
    make('bed2', 'upper', rect('bed2'), FLOORS.upper, this.storeys.upper.group)
    make('bath', 'upper', rect('bath'), FLOORS.upper, this.storeys.upper.group)
    make('living', 'ground', rect('living'), FLOORS.ground, this.storeys.ground.group)
    const deck = { x0: DECK.x0 - 0.15, x1: DECK.x1 + 0.15, z0: DECK.z0 - 0.15, z1: DECK.z1 + 0.15 }
    make('pool', 'lot', deck, 0.08, this.lot)
  }

  /** The tap targets for rooms you can see on a storey: its rooms and the pool deck. */
  pickTargets(floor: Floor) {
    return Object.values(this.rooms).filter(r => r.floor === floor || r.floor === 'lot').map(r => r.pick)
  }

  /** A room's middle on its floor, in the subject's frame. */
  centreOf(id: RoomId) {
    const r = this.rooms[id]
    const p = new THREE.Vector3((r.rect.x0 + r.rect.x1) / 2, r.y, (r.rect.z0 + r.rect.z1) / 2)
    return r.floor === 'lot' ? p : p.add(HOUSE_AT)
  }

  /** The corners of a room's floor and of its walls at knee height, in the subject's frame. */
  roomPoints(id: RoomId, height = KNEE): readonly THREE.Vector3[] {
    // Framings ask for these every frame: keep one array per question, so a move makes no garbage.
    const key = `room|${id}|${height}`
    const hit = this.points.get(key)
    if (hit) return hit
    const r = this.rooms[id]
    const off = r.floor === 'lot' ? new THREE.Vector3() : HOUSE_AT
    const out: THREE.Vector3[] = []
    for (const x of [r.rect.x0, r.rect.x1]) for (const z of [r.rect.z0, r.rect.z1]) for (const y of [r.y, r.y + height]) out.push(new THREE.Vector3(x, y, z).add(off))
    this.points.set(key, out)
    return out
  }

  private readonly points = new Map<string, THREE.Vector3[]>()

  /** The pool's near rim, for framings that should show it. */
  poolPoints() {
    return [new THREE.Vector3(POOL.x0, 0, POOL.z0), new THREE.Vector3(POOL.x1, 0, POOL.z0), new THREE.Vector3(POOL.x0, 0, POOL.z1), new THREE.Vector3(POOL.x1, 0, POOL.z1)]
  }

  /** The pool's corner nearest the main bedroom. */
  poolCorner() {
    return new THREE.Vector3(POOL.x0 + 0.4, 0, POOL.z0 + 0.3)
  }

  /** The whole lot and the house at a height, for the opening framing. */
  lotPoints(height: number): readonly THREE.Vector3[] {
    const key = `lot|${height}`
    const hit = this.points.get(key)
    if (hit) return hit
    const out: THREE.Vector3[] = []
    for (const x of [-LOT / 2, LOT / 2]) for (const z of [-LOT / 2, LOT / 2]) out.push(new THREE.Vector3(x, -0.7, z), new THREE.Vector3(x, 0.8, z))
    for (const x of [0, 8]) for (const z of [0, 6]) out.push(new THREE.Vector3(x, height, z).add(HOUSE_AT))
    this.points.set(key, out)
    return out
  }

  /** The order walls fall in: nearest the camera first. */
  waveOrder(floor: Floor, camera: THREE.Vector3) {
    return [...this.storeys[floor].walls].sort((a, b) => a.centre.clone().add(HOUSE_AT).distanceTo(camera) - b.centre.clone().add(HOUSE_AT).distanceTo(camera))
  }

  /* ------------------------------------------------------------ pose */

  apply() {
    const p = this.pose
    // The opening: the plinth rises out of nothing, the house drops in, props pop.
    const s = Math.max(0.001, p.intro.plinth)
    this.lot.scale.set(s, s, s)
    this.house.position.set(HOUSE_AT.x, HOUSE_AT.y + p.intro.drop, HOUSE_AT.z)
    const k = p.intro.squash
    this.house.scale.set(1 + k * 0.5, 1 - k, 1 + k * 0.5)
    for (const prop of this.props) {
      const t = clamp01((p.intro.props - prop.delay) / 0.32)
      prop.object.scale.setScalar(Math.max(0.001, backOut(t)))
      prop.object.visible = t > 0.001
    }
    // Walls: each slides down from standing into its base.
    for (const floor of ['ground', 'upper'] as Floor[]) {
      const st = this.storeys[floor]
      for (const w of st.walls) {
        const t = Math.min(1, Math.max(0, w.t))
        w.mesh.position.y = -t * (WALL_H - KNEE + 0.02)
        w.mesh.visible = t < 0.999
      }
    }
    // The roof lifts, tilts a little and pops away (0 to 0.55 lifts, 0.5 to 1 pops).
    const lift = easeOut(clamp01(p.roof / 0.55))
    const pop = backIn(clamp01((p.roof - 0.5) / 0.5))
    this.roof.position.y = lift * 1.1
    this.roof.rotation.z = lift * THREE.MathUtils.degToRad(3)
    this.roof.scale.setScalar(Math.max(0.001, 1 - pop))
    this.roof.visible = p.roof < 0.999
    // The upper storey peels off about its back edge at floor level, lifts and pops away.
    const up = this.storeys.upper.group
    const peel = easeOut(clamp01(p.peel / 0.6))
    const gone = backIn(clamp01((p.peel - 0.55) / 0.45))
    const tilt = peel * THREE.MathUtils.degToRad(18)
    const pivot = FLOORS.upper - SLAB
    up.position.set(0, pivot * (1 - Math.cos(tilt)) + peel * 0.6, pivot * Math.sin(tilt))
    up.rotation.x = -tilt
    up.scale.setScalar(Math.max(0.001, 1 - gone))
    up.visible = p.peel < 0.999
    // The selection ring and the lit room.
    for (const r of Object.values(this.rooms)) {
      const on = r.id === p.ring && p.ringGrow > 0.001
      r.ring.visible = on
      if (on) r.ring.scale.setScalar(Math.max(0.001, p.ringGrow))
    }
    for (const [id, mesh] of this.furniture) {
      const sy = id === p.lit ? 1 + 0.06 * p.hop : 1
      const floor = this.rooms[id]?.floor
      mesh.scale.y = sy
      mesh.position.y = floor === 'ground' || floor === 'upper' ? FLOORS[floor] * (1 - sy) : 0
    }
    for (const [id, m] of this.roomMaterials) {
      const lit = id === p.lit ? p.glow : 0
      m.emissive.set('#FFB066')
      m.emissiveIntensity = 0.09 * lit
      m.color.setScalar(1 - (p.lit && id !== p.lit ? 0.1 * p.glow : 0))
    }
    const spot = this.glowSpot
    if (p.lit && p.glow > 0.001) {
      const c = this.centreOf(p.lit)
      const r = this.rooms[p.lit]
      spot.position.set(c.x, c.y + 0.01, c.z)
      spot.scale.set((r.rect.x1 - r.rect.x0) * 1.1, (r.rect.z1 - r.rect.z0) * 1.1, 1)
      ;(spot.material as THREE.MeshBasicMaterial).opacity = 0.16 * p.glow
      spot.visible = true
    } else spot.visible = false
  }

  /** Clipping planes follow each storey as it moves. */
  beforeDraw() {
    this.root.updateMatrixWorld(true)
    for (const floor of ['ground', 'upper'] as Floor[]) {
      const st = this.storeys[floor]
      st.planes.base.copy(st.local.base).applyMatrix4(st.group.matrixWorld)
      st.planes.upper.copy(st.local.upper).applyMatrix4(st.group.matrixWorld)
    }
    const k = Math.min(1, Math.max(0, this.pose.walls.ground))
    this.stairCut.local.constant = k > 0.001 ? FLOORS.ground + 1.05 + (1 - k) * (FLOORS.upper - FLOORS.ground) : 99
    this.stairCut.world.copy(this.stairCut.local).applyMatrix4(this.storeys.ground.group.matrixWorld)
  }
}

/** A rounded-rectangle outline, flat on y = 0, centred: the selection ring on a room's floor. */
function ringGeometry(w: number, d: number, width: number, radius: number) {
  const outer = new THREE.Shape()
  const rr = (s: THREE.Shape | THREE.Path, hw: number, hd: number, r: number, reverse = false) => {
    const pts: [number, number][] = []
    const steps = 8
    const corners: [number, number, number][] = [[hw - r, hd - r, 0], [-hw + r, hd - r, 90], [-hw + r, -hd + r, 180], [hw - r, -hd + r, 270]]
    for (const [cx, cy, a0] of corners) for (let i = 0; i <= steps; i++) {
      const a = THREE.MathUtils.degToRad(a0 + (90 * i) / steps)
      pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r])
    }
    if (reverse) pts.reverse()
    pts.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y)))
  }
  rr(outer, w / 2, d / 2, radius)
  const inner = new THREE.Path()
  rr(inner, w / 2 - width, d / 2 - width, Math.max(0.01, radius - width), true)
  outer.holes.push(inner)
  const g = new THREE.ShapeGeometry(outer, 4)
  g.rotateX(-Math.PI / 2)
  return g
}

/** Merges non-indexed geometries that share position, normal and colour attributes. */
function mergeAll(parts: THREE.BufferGeometry[]) {
  let count = 0
  for (const g of parts) count += g.getAttribute('position').count
  const position = new Float32Array(count * 3)
  const normal = new Float32Array(count * 3)
  const col = new Float32Array(count * 3)
  let o = 0
  for (const g of parts) {
    const n = g.getAttribute('position').count
    position.set((g.getAttribute('position') as THREE.BufferAttribute).array as Float32Array, o * 3)
    normal.set((g.getAttribute('normal') as THREE.BufferAttribute).array as Float32Array, o * 3)
    col.set((g.getAttribute('color') as THREE.BufferAttribute).array as Float32Array, o * 3)
    o += n
  }
  const merged = new THREE.BufferGeometry()
  merged.setAttribute('position', new THREE.BufferAttribute(position, 3))
  merged.setAttribute('normal', new THREE.BufferAttribute(normal, 3))
  merged.setAttribute('color', new THREE.BufferAttribute(col, 3))
  return merged
}

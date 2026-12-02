import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'

/**
 * The soft 3D diorama kit: soft toy-like materials, bevelled forms, and ambient occlusion baked into
 * vertex colours when a part is added. Static parts of a scene merge into one mesh and one draw call.
 * Graded toward a sunny life-sim afternoon: bright, slightly saturated pastels with a soft satin coat.
 */

export type ClayOptions = { roughness?: number; sheen?: number; clearcoat?: number; specular?: number; vertexColors?: boolean; side?: THREE.Side; clip?: THREE.Plane[] }

/** Matte clay or satin plastic: one colour, no maps. */
export function clay(color: THREE.ColorRepresentation, { roughness = 0.5, sheen = 0.25, clearcoat = 0.22, specular = 0.45, vertexColors = false, side = THREE.FrontSide, clip }: ClayOptions = {}) {
  return new THREE.MeshPhysicalMaterial({
    // World-space clipping: the cutaway walls are cut at knee height; shadows follow the cut.
    clippingPlanes: clip ?? null, clipShadows: !!clip,
    color, roughness, metalness: 0, sheen, sheenRoughness: 0.8, sheenColor: '#ffffff',
    clearcoat, clearcoatRoughness: 0.35, vertexColors, side,
    // Matte clay: weak grazing reflections, so undersides do not pick up a bright rim from the room.
    specularIntensity: specular,
  })
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

/** Welds a geometry and recomputes smooth normals, so bevels roll a highlight instead of faceting. */
export function soften(geometry: THREE.BufferGeometry, tolerance = 1e-4) {
  geometry.deleteAttribute('uv')
  geometry.deleteAttribute('normal')
  const welded = mergeVertices(geometry, tolerance)
  geometry.dispose()
  welded.computeVertexNormals()
  return welded
}

/** Built rounded boxes by size: a house repeats the same picket, plank and frame many times, and building one is the costly part. */
const boxes = new Map<string, THREE.BufferGeometry>()

/** A rounded box; each call returns its own copy, so callers may transform it freely. */
export function roundedBox(w: number, h: number, d: number, radius: number, segments = 3) {
  const r = Math.min(radius, w / 2 - 1e-4, h / 2 - 1e-4, d / 2 - 1e-4)
  const key = `${w}|${h}|${d}|${r}|${segments}`
  let base = boxes.get(key)
  if (!base) {
    base = new RoundedBoxGeometry(w, h, d, segments, r)
    base.deleteAttribute("uv")
    boxes.set(key, base)
  }
  return base.clone()
}

/** A flat shape extruded upward (+y) with a rounded bevel; its base sits on y = 0. */
export function slab(shape: THREE.Shape, height: number, bevel: number, curveSegments = 28) {
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(1e-4, height - bevel * 2), bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel,
    bevelOffset: -bevel, bevelSegments: 4, curveSegments,
  })
  geometry.rotateX(-Math.PI / 2)
  geometry.translate(0, bevel, 0)
  return soften(geometry)
}

export function ball(radius: number, squash = 1, detail = 28) {
  const geometry = new THREE.SphereGeometry(radius, detail, Math.round(detail * 0.7))
  geometry.scale(1, squash, 1)
  geometry.deleteAttribute('uv')
  return geometry
}

/** One point of a lathe profile. */
export type ProfilePoint = { r: number; y: number }

/** Appends a rounded corner to a profile: an arc about (cx, cy) from angle a0 to a1 (degrees). */
export function arc(out: ProfilePoint[], cx: number, cy: number, radius: number, a0: number, a1: number, steps = 6) {
  for (let i = 0; i <= steps; i++) {
    const a = THREE.MathUtils.degToRad(a0 + (a1 - a0) * i / steps)
    out.push({ r: cx + Math.cos(a) * radius, y: cy + Math.sin(a) * radius })
  }
  return out
}

/** A turned form from a profile that runs from the axis at the bottom to the axis at the top. */
export function turn(points: ProfilePoint[], segments = 48) {
  const geometry = new THREE.LatheGeometry(points.map(p => new THREE.Vector2(Math.max(0, p.r), p.y)), segments)
  return soften(geometry, 1e-5)
}

/** A thick disc with rounded lips, base on y = 0: the plinth and every mound or cushion. */
export function puck(radius: number, height: number, lip: number, { bottomLip = lip, steps = 7, segments = 64 } = {}) {
  const points: ProfilePoint[] = [{ r: 0, y: 0 }]
  arc(points, radius - bottomLip, bottomLip, bottomLip, -90, 0, steps)
  arc(points, radius - lip, height - lip, lip, 0, 90, steps)
  points.push({ r: 0, y: height })
  return turn(points, segments)
}

export type Placement = {
  at?: [number, number, number]
  rotate?: [number, number, number]
  scale?: number | [number, number, number]
}

const matrix = new THREE.Matrix4()
const euler = new THREE.Euler()
const quat = new THREE.Quaternion()
const vec = new THREE.Vector3()
const scl = new THREE.Vector3()

export function place(geometry: THREE.BufferGeometry, { at = [0, 0, 0], rotate = [0, 0, 0], scale = 1 }: Placement) {
  euler.set(rotate[0], rotate[1], rotate[2])
  quat.setFromEuler(euler)
  if (typeof scale === 'number') scl.setScalar(scale)
  else scl.set(...scale)
  matrix.compose(vec.set(...at), quat, scl)
  geometry.applyMatrix4(matrix)
  return geometry
}

/**
 * Occlusion for a part, 1 = open. Contact: the part darkens toward its own base, where it meets
 * whatever supports it. `ground` adds the shared floor of the scene, so everything darkens near it.
 */
export type Occlusion = { base?: number; reach?: number; min?: number; under?: number }

/** A colour per vertex, from the vertex's position and normal before placement: for gradients across a part, or a wall's two faces. */
export type Tint = (p: THREE.Vector3, n: THREE.Vector3) => THREE.Color

const hsl = { h: 0, s: 0, l: 0 }

/** The afternoon grade: more saturation and a little lift, so the lot reads as a sunny toy world. */
export function grade(c: THREE.Color) {
  c.getHSL(hsl)
  return c.setHSL(hsl.h, Math.min(1, hsl.s * 1.25), hsl.l + (1 - hsl.l) * 0.02)
}

/** How much of the baked occlusion is kept: soft, so the bright lot stays airy. */
const AO_STRENGTH = 0.9

export function paint(geometry: THREE.BufferGeometry, color: THREE.ColorRepresentation, ao: Occlusion = {}, ground?: { y: number; reach: number; min: number }, local?: Float32Array) {
  const position = geometry.getAttribute('position') as THREE.BufferAttribute
  const normal = geometry.getAttribute('normal') as THREE.BufferAttribute | undefined
  const colors = new Float32Array(position.count * 3)
  const c = grade(new THREE.Color(color))
  const { base, reach = 0.05, min = 0.62, under = 0.7 } = ao
  for (let i = 0; i < position.count; i++) {
    const y = position.getY(i)
    let k = 1
    if (base !== undefined) k *= min + (1 - min) * smooth(base, base + reach, y)
    if (ground) k *= ground.min + (1 - ground.min) * smooth(ground.y, ground.y + ground.reach, y)
    // Faces turned to the floor sit in their own shadow.
    if (normal) k *= 1 - (1 - under) * Math.max(0, -normal.getY(i))
    k = 1 - (1 - k) * AO_STRENGTH
    if (local) grade(c.setRGB(local[i * 3], local[i * 3 + 1], local[i * 3 + 2]))
    colors[i * 3] = c.r * k
    colors[i * 3 + 1] = c.g * k
    colors[i * 3 + 2] = c.b * k
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  return geometry
}

/** Places a part and paints its colour and occlusion into vertex colours (a Tint is read before placement). */
export function prepare(geometry: THREE.BufferGeometry, color: THREE.ColorRepresentation | Tint, placement: Placement = {}, ao: Occlusion = {}, ground?: { y: number; reach: number; min: number }) {
  let local: Float32Array | undefined
  if (typeof color === 'function') {
    if (!geometry.getAttribute('normal')) geometry.computeVertexNormals()
    const position = geometry.getAttribute('position') as THREE.BufferAttribute
    const normal = geometry.getAttribute('normal') as THREE.BufferAttribute
    local = new Float32Array(position.count * 3)
    const p = new THREE.Vector3()
    const n = new THREE.Vector3()
    for (let i = 0; i < position.count; i++) {
      const c = color(p.fromBufferAttribute(position, i), n.fromBufferAttribute(normal, i))
      local[i * 3] = c.r
      local[i * 3 + 1] = c.g
      local[i * 3 + 2] = c.b
    }
  }
  place(geometry, placement)
  geometry.deleteAttribute('uv')
  if (!geometry.getAttribute('normal')) geometry.computeVertexNormals()
  return paint(geometry, typeof color === 'function' ? '#ffffff' : color, ao, ground, local)
}

/** Collects painted static parts and merges them into one mesh. */
export class Kit {
  private readonly parts: THREE.BufferGeometry[] = []
  constructor(readonly ground?: { y: number; reach: number; min: number }) {}

  add(geometry: THREE.BufferGeometry, color: THREE.ColorRepresentation | Tint, placement: Placement = {}, ao: Occlusion = {}) {
    this.parts.push(prepare(geometry, color, placement, ao, this.ground))
    return this
  }

  get empty() {
    return this.parts.length === 0
  }

  /** The merged, painted geometry, for callers that need their own mesh or material. */
  geometry() {
    const merged = mergeGeometries(this.parts.map(g => (g.index ? g : soften(g))))!
    this.parts.forEach(g => g.dispose())
    this.parts.length = 0
    return merged
  }

  build(options: ClayOptions = {}) {
    const merged = this.geometry()
    const mesh = new THREE.Mesh(merged, clay('#ffffff', { ...options, vertexColors: true }))
    mesh.castShadow = true
    mesh.receiveShadow = true
    return mesh
  }
}

/** A soft round blob, white in the middle; tinted by the material, it is a contact shadow. */
export function blobTexture(size = 256) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')!
  const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
  gradient.addColorStop(0, 'rgba(255,255,255,1)')
  gradient.addColorStop(0.45, 'rgba(255,255,255,0.55)')
  gradient.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = gradient
  ctx.fillRect(0, 0, size, size)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

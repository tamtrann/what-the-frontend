import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'

/**
 * The soft 3D diorama kit: soft toy-like materials, bevelled forms, and ambient occlusion baked into
 * vertex colours when a part is added. Static parts of a scene merge into one mesh and one draw call.
 * The look is a cosy-game island style: lively colours, gentle occlusion, a light satin coat.
 */

type ClayOptions = { roughness?: number; sheen?: number; clearcoat?: number; specular?: number; vertexColors?: boolean; side?: THREE.Side }

/** Matte clay or satin plastic: one colour, no maps. */
export function clay(color: THREE.ColorRepresentation, { roughness = 0.5, sheen = 0.3, clearcoat = 0.3, specular = 0.45, vertexColors = false, side = THREE.FrontSide }: ClayOptions = {}) {
  return new THREE.MeshPhysicalMaterial({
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

export function roundedBox(w: number, h: number, d: number, radius: number, segments = 3) {
  const r = Math.min(radius, w / 2 - 1e-4, h / 2 - 1e-4, d / 2 - 1e-4)
  const geometry = new RoundedBoxGeometry(w, h, d, segments, r)
  geometry.deleteAttribute('uv')
  return geometry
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

/** A tube along a curve whose radius follows `radius(t)`, with round ends. */
export function ribbon(curve: THREE.Curve<THREE.Vector3>, radius: (t: number) => number, tubular = 64, radial = 16) {
  const tube = new THREE.TubeGeometry(curve, tubular, 1, radial, false)
  const position = tube.getAttribute('position') as THREE.BufferAttribute
  const centre = new THREE.Vector3()
  const p = new THREE.Vector3()
  for (let i = 0; i <= tubular; i++) {
    const t = i / tubular
    curve.getPointAt(t, centre)
    const r = radius(t)
    for (let j = 0; j <= radial; j++) {
      const k = i * (radial + 1) + j
      p.fromBufferAttribute(position, k).sub(centre).multiplyScalar(r).add(centre)
      position.setXYZ(k, p.x, p.y, p.z)
    }
  }
  const parts = [soften(tube)]
  for (const t of [0, 1]) {
    const cap = ball(radius(t), 1, 16)
    curve.getPointAt(t, centre)
    cap.translate(centre.x, centre.y, centre.z)
    parts.push(cap)
  }
  return mergeGeometries(parts)!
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

/** A colour per vertex, from the vertex's position before placement: for gradients across a part. */
export type Tint = (p: THREE.Vector3) => THREE.Color

const hsl = { h: 0, s: 0, l: 0 }

/** The island grade: a little more saturation and a touch of lift, so colours read like painted toys. */
function grade(c: THREE.Color) {
  c.getHSL(hsl)
  return c.setHSL(hsl.h, Math.min(1, hsl.s * 1.35), hsl.l + (1 - hsl.l) * 0.06)
}

/** How much of the baked occlusion is kept: gentle, so forms stay bright and soft. */
const AO_STRENGTH = 0.65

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

/** Collects painted static parts and merges them into one mesh. */
export class Kit {
  private readonly parts: THREE.BufferGeometry[] = []
  constructor(readonly ground?: { y: number; reach: number; min: number }) {}

  add(geometry: THREE.BufferGeometry, color: THREE.ColorRepresentation | Tint, placement: Placement = {}, ao: Occlusion = {}) {
    let local: Float32Array | undefined
    if (typeof color === 'function') {
      const position = geometry.getAttribute('position') as THREE.BufferAttribute
      local = new Float32Array(position.count * 3)
      const p = new THREE.Vector3()
      for (let i = 0; i < position.count; i++) {
        const c = color(p.fromBufferAttribute(position, i))
        local[i * 3] = c.r
        local[i * 3 + 1] = c.g
        local[i * 3 + 2] = c.b
      }
    }
    place(geometry, placement)
    geometry.deleteAttribute('uv')
    if (!geometry.getAttribute('normal')) geometry.computeVertexNormals()
    this.parts.push(paint(geometry, typeof color === 'function' ? '#ffffff' : color, ao, this.ground, local))
    return this
  }

  build(options: ClayOptions = {}) {
    const merged = mergeGeometries(this.parts.map(g => (g.index ? g : soften(g))))!
    this.parts.forEach(g => g.dispose())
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

/** A seeded random source, so every take builds the same scene. */
export function seeded(seed: number) {
  let s = seed >>> 0 || 1
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296)
}

/** A closed, rounded blob outline through `points` (x, z on the floor), for terraces and paddies. */
export function blobShape(points: [number, number][]) {
  const curve = new THREE.CatmullRomCurve3(points.map(([x, z]) => new THREE.Vector3(x, -z, 0)), true, 'centripetal')
  return new THREE.Shape(curve.getSpacedPoints(96).slice(0, -1).map(p => new THREE.Vector2(p.x, p.y)))
}

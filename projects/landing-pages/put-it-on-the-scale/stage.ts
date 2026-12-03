import * as THREE from 'three'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { blobTexture } from './clay'
import { EXPOSURE, type Tier } from './look'
import type { Built } from './produce'

/**
 * One transparent, viewport-sized canvas laid over the page. It draws only what is live (the hero
 * diorama, and anything in flight); every card and tile shows a print: the same subject rendered
 * once, with the same projection, over the slot's own colour. At a handoff the live render lands on
 * the printed pixels.
 */

export type Rect = { x: number; y: number; w: number; h: number }

/** Where a subject sits inside a frame: centre (fractions), framing size (fraction of the frame height) and view angles (degrees). */
export type View = { cx: number; cy: number; size: number; yaw: number; elevation: number }

/** A camera in viewport pixels: the subject's focus lands on (x, y), its framing sphere spans p pixels, f is the focal length in pixels. */
export type Shot = { x: number; y: number; p: number; f: number; yaw: number; elevation: number }

const TAN14 = Math.tan(THREE.MathUtils.degToRad(14))

export function shotFor(rect: Rect, view: View): Shot {
  return {
    x: rect.x + view.cx * rect.w,
    y: rect.y + view.cy * rect.h,
    p: view.size * Math.min(rect.h, rect.w),
    f: (Math.max(view.cy, 1 - view.cy) * rect.h) / TAN14,
    yaw: view.yaw,
    elevation: view.elevation,
  }
}

export function mixShot(a: Shot, b: Shot, t: number): Shot {
  const lerp = (u: number, v: number) => u + (v - u) * t
  const loglerp = (u: number, v: number) => Math.exp(lerp(Math.log(u), Math.log(v)))
  return { x: lerp(a.x, b.x), y: lerp(a.y, b.y), p: loglerp(a.p, b.p), f: loglerp(a.f, b.f), yaw: lerp(a.yaw, b.yaw), elevation: lerp(a.elevation, b.elevation) }
}

type Subject = { built: Built; group: THREE.Group; contact: THREE.Mesh }

export class Stage {
  readonly renderer: THREE.WebGLRenderer
  readonly scene = new THREE.Scene()
  private readonly camera = new THREE.PerspectiveCamera(28, 1, 0.01, 100)
  private readonly key = new THREE.DirectionalLight('#FFDDB0', 2.7)
  private readonly environment: THREE.WebGLRenderTarget
  private readonly blob = blobTexture()
  private readonly subjects = new Map<string, Subject>()
  private viewport = { w: 1, h: 1 }

  constructor(canvas: HTMLCanvasElement, readonly tier: Tier, pixelRatio?: number) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' })
    // Device pixels on every tier: prints and the live render must share one pixel grid for the handoff.
    this.renderer.setPixelRatio(pixelRatio ?? Math.min(devicePixelRatio, 2))
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    this.renderer.toneMapping = THREE.NeutralToneMapping
    this.renderer.toneMappingExposure = EXPOSURE
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFShadowMap
    this.renderer.setClearColor(0x000000, 0)
    this.renderer.autoClear = false

    const pmrem = new THREE.PMREMGenerator(this.renderer)
    const room = new RoomEnvironment()
    this.environment = pmrem.fromScene(room, 0.04)
    room.dispose()
    pmrem.dispose()
    this.scene.environment = this.environment.texture
    // Island light: a warm low sun, a cool sky in the shadows and a sandy bounce from below.
    this.scene.environmentIntensity = 0.5
    this.scene.add(new THREE.HemisphereLight('#B9DDFF', '#F5D9A0', 1.1))
    this.key.castShadow = true
    this.key.shadow.mapSize.setScalar(tier === 'full' ? 2048 : 1024)
    this.key.shadow.radius = 6
    this.key.shadow.bias = -0.0004
    this.key.shadow.normalBias = 0.02
    this.scene.add(this.key, this.key.target)
  }

  get pixelRatio() {
    return this.renderer.getPixelRatio()
  }

  add(id: string, built: Built) {
    const group = new THREE.Group()
    group.add(built.root)
    built.root.traverse(o => {
      if (o instanceof THREE.Mesh) o.castShadow = o.receiveShadow = true
    })
    // A soft contact blob under the subject, softer than any shadow map.
    // No shadow-catching floor: it left a light halo under every subject. The blob grounds subjects
    // on the page, and the tray receives the hero's real shadows.
    const contact = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: this.blob, color: '#1D3A2A', transparent: true, opacity: 0.3, depthWrite: false, toneMapped: false }))
    contact.rotation.x = -Math.PI / 2
    contact.position.y = 0.002
    contact.scale.setScalar(built.radius * 2.1)
    contact.renderOrder = -1
    group.add(contact)
    group.visible = false
    this.scene.add(group)
    this.subjects.set(id, { built, group, contact })
  }

  layout(viewport: { w: number; h: number }) {
    this.viewport = viewport
    this.renderer.setSize(viewport.w, viewport.h, false)
  }

  clear() {
    this.renderer.setScissorTest(false)
    this.renderer.setViewport(0, 0, this.viewport.w, this.viewport.h)
    this.renderer.setClearColor(0x000000, 0)
    this.renderer.clear()
  }

  /**
   * Where a point of subject `id` (in its own space) lands on screen under `shot`, and how many
   * pixels across a sphere of `radius` around it spans there.
   */
  project(id: string, shot: Shot, point: THREE.Vector3, radius: number) {
    const s = this.subjects.get(id)
    if (!s) return null
    const rect = { x: 0, y: 0, ...this.viewport }
    this.aim(s, shot, rect)
    const cam = this.camera
    cam.updateMatrixWorld()
    const p = point.clone().project(cam)
    const right = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0).multiplyScalar(radius)
    const q = point.clone().add(right).project(cam)
    const x = (p.x + 1) / 2 * rect.w
    const y = (1 - p.y) / 2 * rect.h
    return { x, y, d: 2 * Math.abs((q.x + 1) / 2 * rect.w - x) }
  }

  /** Renders subject `id` with `shot`, clipped to `clip`; with `background`, the clip is cleared to it first. */
  draw(id: string, shot: Shot, clip?: Rect, background?: string, contact = 1, drop?: { y: number; squash: number }) {
    const s = this.subjects.get(id)
    if (!s) return
    this.subjects.forEach(other => (other.group.visible = other === s))
    // A drop lifts the subject (units) and squashes it on landing; its contact shadow stays on the floor.
    const dropY = drop?.y ?? 0
    const k = drop?.squash ?? 0
    s.built.root.position.y = dropY
    s.built.root.scale.set(1 + k * 0.5, 1 - k, 1 + k * 0.5)
    const rect = clip ?? { x: 0, y: 0, ...this.viewport }
    const { yaw, focus } = this.aim(s, shot, rect)
    const cam = this.camera
    ;(s.contact.material as THREE.MeshBasicMaterial).opacity = 0.3 * contact
    s.contact.visible = contact > 0.001

    // The key comes from the upper left of the view, at about 42° elevation.
    const r = s.built.radius
    const keyYaw = yaw - THREE.MathUtils.degToRad(55)
    this.key.position.set(Math.sin(keyYaw) * r * 3, r * 3.4, Math.cos(keyYaw) * r * 3).add(focus)
    this.key.target.position.copy(focus)
    const sc = this.key.shadow.camera
    sc.left = sc.bottom = -r * 1.6
    sc.right = sc.top = r * 1.6
    sc.near = 0.01
    sc.far = r * 10
    sc.updateProjectionMatrix()
    // The contact blob leans away from the key, under the side the shadow falls on.
    s.contact.position.set(-Math.sin(keyYaw) * r * 0.12, 0.002, -Math.cos(keyYaw) * r * 0.12)
    s.contact.scale.setScalar(r * 2.1)

    const renderer = this.renderer
    const y = this.viewport.h - rect.y - rect.h
    renderer.setViewport(rect.x, y, rect.w, rect.h)
    renderer.setScissor(rect.x, y, rect.w, rect.h)
    renderer.setScissorTest(true)
    if (background === 'transparent') renderer.clear()
    else if (background) {
      renderer.setClearColor(background, 1)
      renderer.clear()
      renderer.setClearColor(0x000000, 0)
    } else renderer.clearDepth()
    renderer.render(this.scene, cam)
    renderer.setScissorTest(false)
    renderer.setViewport(0, 0, this.viewport.w, this.viewport.h)
  }

  /** Points the camera for `shot` within `rect`. */
  private aim(s: Subject, shot: Shot, rect: Rect) {
    const cam = this.camera
    const left = shot.x - rect.x
    const top = shot.y - rect.y
    const fullW = 2 * Math.max(left, rect.w - left, 1)
    const fullH = 2 * Math.max(top, rect.h - top, 1)
    cam.fov = THREE.MathUtils.radToDeg(2 * Math.atan(fullH / 2 / shot.f))
    cam.aspect = fullW / fullH
    const distance = (2 * shot.f * s.built.radius) / shot.p
    const yaw = THREE.MathUtils.degToRad(shot.yaw)
    const elevation = THREE.MathUtils.degToRad(shot.elevation)
    const focus = new THREE.Vector3(0, s.built.centre, 0)
    cam.position.set(Math.sin(yaw) * Math.cos(elevation), Math.sin(elevation), Math.cos(yaw) * Math.cos(elevation)).multiplyScalar(distance).add(focus)
    cam.lookAt(focus)
    cam.near = distance * 0.2
    cam.far = distance * 4
    cam.setViewOffset(fullW, fullH, fullW / 2 - left, fullH / 2 - top, rect.w, rect.h)
    cam.updateProjectionMatrix()
    return { yaw, focus }
  }

  /** Prints subject `id` into a canvas the size of a slot (CSS pixels), over the slot's colour. */
  print(id: string, view: View, w: number, h: number, background: string, into?: HTMLCanvasElement) {
    const dpr = this.pixelRatio
    const canvas = into ?? document.createElement('canvas')
    canvas.width = Math.round(w * dpr)
    canvas.height = Math.round(h * dpr)
    const local = { x: 0, y: 0, w, h }
    this.draw(id, shotFor(local, view), local, background)
    const ctx = canvas.getContext('2d')!
    // The canvas's origin is its bottom-left in GL, but drawImage reads it top-down.
    ctx.drawImage(this.renderer.domElement, 0, 0, canvas.width, canvas.height, 0, 0, canvas.width, canvas.height)
    return canvas
  }

  dispose() {
    this.subjects.forEach(s => {
      s.contact.geometry.dispose()
      ;(s.contact.material as THREE.Material).dispose()
      s.built.root.traverse(o => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose()
          ;(Array.isArray(o.material) ? o.material : [o.material]).forEach(m => m.dispose())
        }
      })
    })
    this.blob.dispose()
    this.environment.dispose()
    this.renderer.dispose()
    this.renderer.forceContextLoss()
  }
}

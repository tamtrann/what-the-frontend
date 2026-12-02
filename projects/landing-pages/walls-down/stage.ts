import * as THREE from 'three'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { blobTexture } from './clay'
import { EXPOSURE, type Tier } from './look'

/**
 * One transparent, viewport-sized canvas laid over the page. It draws only what is live (the lot on
 * the listing's stage); every room tile shows a print: the same subject rendered once, with the same
 * projection, over the slot's own colour.
 */

export type Rect = { x: number; y: number; w: number; h: number }

/** Where a subject sits inside a frame: centre (fractions), framing size (fraction of the frame height) and view angles (degrees). */
export type View = { cx: number; cy: number; size: number; yaw: number; elevation: number }

/** A camera in viewport pixels: the subject's focus lands on (x, y), its framing sphere spans p pixels, f is the focal length in pixels. */
export type Shot = { x: number; y: number; p: number; f: number; yaw: number; elevation: number }

/** Something the stage can draw. */
export type Built = {
  root: THREE.Group
  /** Radius of the sphere that frames it. */
  radius: number
  /** Height of the framing centre. */
  centre: number
  /** Where the camera looks, when it is not (0, centre, 0). */
  focus?: THREE.Vector3
  /**
   * A sun fixed in the subject's world (yaw and elevation in degrees) and the area its shadows must
   * cover. Without it, the key follows the camera from the upper left.
   */
  sun?: { yaw: number; elevation: number; centre: THREE.Vector3; radius: number }
  /** Radius of the contact shadow under the subject, when it differs from the framing radius. */
  footprint?: number
  /** Runs before each draw, after the camera is placed: clipping planes follow the subject's pose here. */
  beforeDraw?(camera: THREE.Camera): void
}

/** Half the vertical field of view: a long lens, close to the flat look of a life-sim camera. */
const TAN_HALF = Math.tan(THREE.MathUtils.degToRad(13))

export function shotFor(rect: Rect, view: View): Shot {
  return {
    x: rect.x + view.cx * rect.w,
    y: rect.y + view.cy * rect.h,
    p: view.size * Math.min(rect.h, rect.w),
    f: (Math.max(view.cy, 1 - view.cy) * rect.h) / TAN_HALF,
    yaw: view.yaw,
    elevation: view.elevation,
  }
}

type Subject = { built: Built; group: THREE.Group; contact: THREE.Mesh }

export class Stage {
  readonly renderer: THREE.WebGLRenderer
  readonly scene = new THREE.Scene()
  readonly camera = new THREE.PerspectiveCamera(28, 1, 0.01, 100)
  private readonly key = new THREE.DirectionalLight('#FFF0D8', 2.9)
  private readonly environment: THREE.WebGLRenderTarget
  private readonly blob = blobTexture()
  private readonly subjects = new Map<string, Subject>()
  private readonly raycaster = new THREE.Raycaster()
  private viewport = { w: 1, h: 1 }

  constructor(canvas: HTMLCanvasElement, readonly tier: Tier, pixelRatio?: number) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' })
    // Device pixels on every tier: prints and the live render must share one pixel grid.
    this.renderer.setPixelRatio(pixelRatio ?? Math.min(devicePixelRatio, 2))
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    this.renderer.toneMapping = THREE.NeutralToneMapping
    this.renderer.toneMappingExposure = EXPOSURE
    this.renderer.shadowMap.enabled = true
    // r187 removed PCFSoftShadowMap; PCF with a radius gives the soft edge.
    this.renderer.shadowMap.type = THREE.PCFShadowMap
    this.renderer.localClippingEnabled = true
    this.renderer.setClearColor(0x000000, 0)
    this.renderer.autoClear = false

    const pmrem = new THREE.PMREMGenerator(this.renderer)
    const room = new RoomEnvironment()
    this.environment = pmrem.fromScene(room, 0.04)
    room.dispose()
    pmrem.dispose()
    this.scene.environment = this.environment.texture
    // A sunny afternoon: a warm sun, a blue sky fill and a green bounce from the lawn.
    this.scene.environmentIntensity = 0.42
    this.scene.add(new THREE.HemisphereLight('#CFE6FF', '#D8EBB5', 0.85))
    this.key.castShadow = true
    this.key.shadow.mapSize.setScalar(tier === 'full' ? 2048 : 1024)
    this.key.shadow.radius = 5
    this.key.shadow.bias = -0.0004
    this.key.shadow.normalBias = 0.025
    this.scene.add(this.key, this.key.target)
  }

  get pixelRatio() {
    return this.renderer.getPixelRatio()
  }

  add(id: string, built: Built) {
    const group = new THREE.Group()
    group.add(built.root)
    built.root.traverse(o => {
      if (o instanceof THREE.Mesh && !o.userData.flat) {
        o.castShadow = !o.userData.noCast
        o.receiveShadow = !o.userData.noReceive
      }
    })
    // A soft contact blob under the subject, softer than any shadow map. No shadow-catching floor:
    // it leaves a light halo under every subject.
    const contact = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: this.blob, color: '#3A4A2C', transparent: true, opacity: 0.3, depthWrite: false, toneMapped: false }))
    contact.rotation.x = -Math.PI / 2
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

  /** The first of `targets` under viewport point (x, y) when subject `id` is drawn with `shot`. */
  pick(id: string, shot: Shot, x: number, y: number, targets: THREE.Object3D[]) {
    const s = this.subjects.get(id)
    if (!s) return null
    const rect = { x: 0, y: 0, ...this.viewport }
    this.aim(s, shot, rect)
    this.camera.updateMatrixWorld()
    s.built.root.updateMatrixWorld(true)
    // setFromCamera honours the view offset, so viewport coordinates map straight to NDC.
    this.raycaster.setFromCamera(new THREE.Vector2((x / rect.w) * 2 - 1, 1 - (y / rect.h) * 2), this.camera)
    return this.raycaster.intersectObjects(targets, false)[0] ?? null
  }

  /** Renders subject `id` with `shot`, clipped to `clip`; with `background`, the clip is cleared to it first. */
  draw(id: string, shot: Shot, clip?: Rect, background?: string, contact = 1) {
    const s = this.subjects.get(id)
    if (!s) return
    this.subjects.forEach(other => (other.group.visible = other === s))
    const rect = clip ?? { x: 0, y: 0, ...this.viewport }
    const { yaw, focus } = this.aim(s, shot, rect)
    const cam = this.camera
    ;(s.contact.material as THREE.MeshBasicMaterial).opacity = 0.3 * contact
    s.contact.visible = contact > 0.001

    const sun = s.built.sun
    if (sun) {
      // A sun fixed in the world: orbiting the lot sweeps its shadows across the lawn.
      const y = THREE.MathUtils.degToRad(sun.yaw)
      const e = THREE.MathUtils.degToRad(sun.elevation)
      const r = sun.radius
      this.key.position.set(Math.sin(y) * Math.cos(e), Math.sin(e), Math.cos(y) * Math.cos(e)).multiplyScalar(r * 3).add(sun.centre)
      this.key.target.position.copy(sun.centre)
      const sc = this.key.shadow.camera
      sc.left = sc.bottom = -r
      sc.right = sc.top = r
      sc.near = 0.01
      sc.far = r * 6
      sc.updateProjectionMatrix()
      const f = s.built.footprint ?? r
      s.contact.position.set(sun.centre.x - Math.sin(y) * f * 0.05, -0.75, sun.centre.z - Math.cos(y) * f * 0.05)
      s.contact.scale.setScalar(f * 2.3)
    } else {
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
      s.contact.position.set(focus.x - Math.sin(keyYaw) * r * 0.12, 0.002, focus.z - Math.cos(keyYaw) * r * 0.12)
      s.contact.scale.setScalar((s.built.footprint ?? r) * 2.1)
    }
    s.built.beforeDraw?.(cam)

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
    const focus = s.built.focus?.clone() ?? new THREE.Vector3(0, s.built.centre, 0)
    cam.position.set(Math.sin(yaw) * Math.cos(elevation), Math.sin(elevation), Math.cos(yaw) * Math.cos(elevation)).multiplyScalar(distance).add(focus)
    cam.up.set(0, 1, 0)
    cam.lookAt(focus)
    cam.near = distance * 0.2
    cam.far = distance * 4
    cam.setViewOffset(fullW, fullH, fullW / 2 - left, fullH / 2 - top, rect.w, rect.h)
    cam.updateProjectionMatrix()
    return { yaw, focus }
  }

  /**
   * Compiles every shader subject `id` needs without blocking the page (parallel compile where the
   * driver supports it), so its first frames never stall on a compile.
   */
  async compile(id: string) {
    const s = this.subjects.get(id)
    if (!s) return
    this.subjects.forEach(other => (other.group.visible = other === s))
    s.built.beforeDraw?.(this.camera)
    await this.renderer.compileAsync(this.scene, this.camera)
  }

  /** Prints subject `id` into a canvas the size of a slot (CSS pixels), over the slot's colour. */
  print(id: string, view: View | Shot, w: number, h: number, background: string, into?: HTMLCanvasElement) {
    const dpr = this.pixelRatio
    const canvas = into ?? document.createElement('canvas')
    // A page laid out at zero size (a hidden tab) has nothing to print yet.
    if (!this.renderer.domElement.width || !this.renderer.domElement.height) return canvas
    canvas.width = Math.round(w * dpr)
    canvas.height = Math.round(h * dpr)
    const local = { x: 0, y: 0, w, h }
    this.draw(id, 'f' in view ? view : shotFor(local, view), local, background)
    const ctx = canvas.getContext('2d')!
    ctx.drawImage(this.renderer.domElement, 0, 0, canvas.width, canvas.height, 0, 0, canvas.width, canvas.height)
    return canvas
  }

  dispose() {
    const seen = new Set<unknown>()
    this.subjects.forEach(s => {
      s.contact.geometry.dispose()
      ;(s.contact.material as THREE.Material).dispose()
      s.built.root.traverse(o => {
        if (o instanceof THREE.Mesh) {
          if (!seen.has(o.geometry)) { seen.add(o.geometry); o.geometry.dispose() }
          for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
            if (seen.has(m)) continue
            seen.add(m)
            for (const v of Object.values(m)) if (v instanceof THREE.Texture) v.dispose()
            m.dispose()
          }
        }
      })
    })
    this.blob.dispose()
    this.environment.dispose()
    this.renderer.dispose()
    this.renderer.forceContextLoss()
  }
}

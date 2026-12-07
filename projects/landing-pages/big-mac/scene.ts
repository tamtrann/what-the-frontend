import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import { BURGER_SCALE, LAYERS, type AssetName, type Pose } from './build'
import { createInk, createRiso, halftoneShadow, outlineMaterial, type Look } from './look'

const FOV = 24
const AZIMUTH = THREE.MathUtils.degToRad(14)
const RIGHT = new THREE.Vector3(Math.cos(AZIMUTH), 0, -Math.sin(AZIMUTH))
/** The carton is stretched upward so the assembled burger fits under the closed lid. */
const CARTON_STRETCH = 1.14
const LID_OPEN = THREE.MathUtils.degToRad(-100)
const HEEL_FLOOR = 0.002
/** The lid's hinge in the carton file, at its back top edge. */
const HINGE = new THREE.Vector3(0, 0.042, -0.065)

export type FileName = AssetName | 'carton'

/** The carton's printing: plain white board, or brand red on the outside with the white board inside. */
export type Carton = 'white' | 'red'

/**
 * Tints only the outer faces of the paperboard. A face is outer when its normal points away from
 * the middle of its own piece, so the inside of the box and the underside of the lid stay white.
 */
function printOutside(material: THREE.MeshStandardMaterial, geometry: THREE.BufferGeometry, color: string) {
  geometry.computeBoundingBox()
  const centre = geometry.boundingBox!.getCenter(new THREE.Vector3())
  const tint = new THREE.Color(color)
  const printed = material.clone()
  printed.onBeforeCompile = shader => {
    shader.uniforms.uCentre = { value: centre }
    shader.uniforms.uTint = { value: tint }
    shader.vertexShader = 'uniform vec3 uCentre;\nvarying float vOuter;\n' + shader.vertexShader.replace('#include <beginnormal_vertex>',
      '#include <beginnormal_vertex>\n  vOuter = step(0.0, dot(objectNormal, position - uCentre));')
    shader.fragmentShader = 'uniform vec3 uTint;\nvarying float vOuter;\n' + shader.fragmentShader.replace('#include <map_fragment>',
      '#include <map_fragment>\n  diffuseColor.rgb *= mix(vec3(1.0), uTint, vOuter);')
  }
  printed.customProgramCacheKey = () => 'carton-print'
  return printed
}

/** How the camera frames the subject in one state; the live frame blends between these. */
/** `raise` lifts the subject by a fraction of the canvas height, to clear the docked phone callout. */
export type Frame = { targetY: number; height: number; elevation: number; anchor: number; raise?: number }

const FRAMES: Record<'desktop' | 'phone', Record<'closed' | 'open' | 'apart' | 'detail', Frame>> = {
  desktop: {
    closed: { targetY: 0.045, height: 0.2, elevation: 17, anchor: 0.5 },
    open: { targetY: 0.085, height: 0.25, elevation: 13, anchor: 0.48 },
    apart: { targetY: 0.118, height: 0.305, elevation: 12, anchor: 0.44 },
    detail: { targetY: 0.13, height: 0.265, elevation: 12, anchor: 0.4 },
  },
  phone: {
    closed: { targetY: 0.045, height: 0.21, elevation: 17, anchor: 0.5 },
    open: { targetY: 0.085, height: 0.27, elevation: 13, anchor: 0.5 },
    apart: { targetY: 0.128, height: 0.3, elevation: 12, anchor: 0.38 },
    detail: { targetY: 0.13, height: 0.36, elevation: 12, anchor: 0.38, raise: 0.17 },
  },
}

const ease = (t: number) => { const c = Math.min(1, Math.max(0, t)); return c * c * (3 - 2 * c) }
const lerp = (a: number, b: number, t: number) => a + (b - a) * t
function blend(a: Frame, b: Frame, t: number): Frame {
  return {
    targetY: lerp(a.targetY, b.targetY, t),
    height: Math.exp(lerp(Math.log(a.height), Math.log(b.height), t)),
    elevation: lerp(a.elevation, b.elevation, t),
    anchor: lerp(a.anchor, b.anchor, t),
    raise: lerp(a.raise ?? 0, b.raise ?? 0, t),
  }
}

/** A warm studio for the glaze and cheese to reflect: a big softbox on the key side, a yellow card in front. */
function studio(renderer: THREE.WebGLRenderer) {
  const scene = new THREE.Scene()
  const room = new THREE.Mesh(
    new THREE.SphereGeometry(20, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      vertexShader: 'varying vec3 vDir; void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'varying vec3 vDir; void main() { vec3 low = vec3(0.18, 0.13, 0.10); vec3 top = vec3(0.91, 0.84, 0.72); gl_FragColor = vec4(mix(low, top, smoothstep(-0.4, 0.6, vDir.y)), 1.0); }',
    }),
  )
  const panel = (w: number, h: number, color: string, intensity: number, position: [number, number, number]) => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(intensity), side: THREE.DoubleSide }))
    mesh.position.set(...position)
    mesh.lookAt(0, 0, 0)
    return mesh
  }
  scene.add(room,
    panel(9, 7, '#FFE4C4', 2.6, [-9, 5, 3.5]),
    panel(10, 2.5, '#FFC72C', 0.5, [0, -2, 9]),
    panel(2, 9, '#FFFFFF', 1.6, [6, 3, -7]))
  const pmrem = new THREE.PMREMGenerator(renderer)
  const target = pmrem.fromScene(scene, 0.04)
  pmrem.dispose()
  scene.traverse(object => {
    if (object instanceof THREE.Mesh) { object.geometry.dispose(); (object.material as THREE.Material).dispose() }
  })
  return target
}

/** A soft rounded-square shadow under the box, generated once. */
function contactTexture() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 256
  const ctx = canvas.getContext('2d')!
  ctx.filter = 'blur(14px)'
  ctx.fillStyle = '#000'
  ctx.beginPath()
  ctx.roundRect(40, 40, 176, 176, 26)
  ctx.fill()
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.NoColorSpace
  return texture
}

/** Size of the focused layer in the detail view, relative to its resting size. */
export const FOCUS_SCALE = 1.14

/** Width of the edge drawn around the focused layer, in metres. */
const FOCUS_EDGE = 0.0019

/** The colour of the focused layer's edge: paper white or brand red. */
export type FocusEdge = 'white' | 'red'
const EDGE_COLOURS: Record<FocusEdge, string> = { white: '#FFFDF6', red: '#DA291C' }


function physical(source: THREE.MeshStandardMaterial, params: THREE.MeshPhysicalMaterialParameters) {
  return new THREE.MeshPhysicalMaterial({
    map: source.map, normalMap: source.normalMap, normalScale: source.normalScale.clone(),
    roughnessMap: source.roughnessMap, metalnessMap: source.metalnessMap, aoMap: source.aoMap, metalness: 0, ...params,
  })
}

/**
 * Gives every asset its surface. Bread gets a soft warm sheen instead of a glossy coat (that is
 * what read as plastic); the patty and lettuce stay mostly matte; only the pickles and cheese shine.
 */
function finish(name: FileName, source: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial {
  const crumb = { sheen: 0.55, sheenRoughness: 0.85, sheenColor: new THREE.Color('#F6D7A4') }
  switch (name) {
    case 'crown': return physical(source, { roughness: 0.95, clearcoat: 0.12, clearcoatRoughness: 0.6, ...crumb, sheenColor: new THREE.Color('#FFD39A') })
    case 'club': case 'heel': return physical(source, { roughness: 1, envMapIntensity: 0.45, ...crumb })
    case 'cheese': return physical(source, { roughness: 0.5, sheen: 0.35, sheenRoughness: 0.5, sheenColor: new THREE.Color('#FFC46B'), specularIntensity: 0.45 })
    case 'pickles': return physical(source, { roughness: 0.55, clearcoat: 0.35, clearcoatRoughness: 0.3 })
    default: {
      const m = source.clone()
      const settings: Partial<Record<FileName, [number, number]>> = { patty: [0.95, 0.45], dressing: [1.25, 0.5], carton: [1, 0.55] }
      const [roughness, env] = settings[name] ?? [1, 1]
      m.roughness = roughness
      m.envMapIntensity = env
      if (name === 'dressing') m.side = THREE.DoubleSide
      return m
    }
  }
}

export type Piece = { holder: THREE.Group; spin: THREE.Group; mesh: THREE.Mesh; edge: THREE.Mesh; edgeWidth: { value: number } }

/**
 * The 3D hero: a lit carton with the nine-layer burger inside, on a transparent canvas over
 * the page's yellow sweep. Rendering is on demand; the controller decides when.
 */
export class BigMacScene {
  readonly renderer: THREE.WebGLRenderer
  readonly scene = new THREE.Scene()
  readonly camera = new THREE.PerspectiveCamera(FOV, 1, 0.02, 4)
  readonly root = new THREE.Group()
  readonly burger = new THREE.Group()
  readonly lidHinge = new THREE.Group()
  pieces: Piece[] = []
  private readonly environment: THREE.WebGLRenderTarget
  private readonly contact: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>
  private readonly floor: THREE.Mesh<THREE.PlaneGeometry, THREE.ShadowMaterial>
  private readonly key: THREE.DirectionalLight
  private readonly owned = new Set<{ dispose(): void }>()
  private readonly raycaster = new THREE.Raycaster()
  private readonly dot = { value: 6 }
  private readonly post: { render(): void; setSize(w: number, h: number, ratio: number): void; dispose(): void } | null = null
  private readonly outline: THREE.MeshBasicMaterial | null = null
  width = 1
  height = 1
  phone = false
  disposed = false

  constructor(canvas: HTMLCanvasElement, readonly look: Look = 'photo', readonly carton: Carton = 'white', readonly focusEdge: FocusEdge = 'white') {
    this.renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' })
    this.renderer.setClearColor(0x000000, 0)
    this.renderer.toneMapping = THREE.NeutralToneMapping
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFShadowMap
    this.environment = studio(this.renderer)
    this.scene.environment = this.environment.texture
    this.scene.environmentIntensity = 0.42

    // Side-lit from the left, so shadows fall to the right across the yellow sweep.
    this.key = new THREE.DirectionalLight('#FFE1BF', 3.6)
    this.key.position.set(-0.78, 0.55, 0.3).multiplyScalar(0.6).add(new THREE.Vector3(0, 0.12, 0))
    this.key.target.position.set(0, 0.12, 0)
    this.key.castShadow = true
    this.key.shadow.mapSize.set(2048, 2048)
    Object.assign(this.key.shadow.camera, { left: -0.2, right: 0.2, top: 0.24, bottom: -0.2, near: 0.05, far: 1.4 })
    this.key.shadow.bias = -0.0003
    this.key.shadow.normalBias = 0.0008
    this.key.shadow.radius = 3
    const rim = new THREE.DirectionalLight('#FFF4E8', 1.7)
    rim.position.set(0.45, 0.5, -0.75)
    this.scene.add(this.key, this.key.target, rim, new THREE.HemisphereLight('#FFF1DC', '#F2B32A', 0.14))

    this.floor = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 1.2), new THREE.ShadowMaterial({ color: '#7A3E05', opacity: 0.38 }))
    this.floor.rotation.x = -Math.PI / 2
    this.floor.receiveShadow = true
    const contactMap = contactTexture()
    this.contact = new THREE.Mesh(new THREE.PlaneGeometry(0.15, 0.15),
      new THREE.MeshBasicMaterial({ color: '#5A2D04', alphaMap: contactMap, transparent: true, opacity: 0.55, depthWrite: false }))
    this.contact.rotation.x = -Math.PI / 2
    this.contact.position.y = 0.0004
    if (look === 'sticker') {
      // A printed look: halftone shadow, a paper edge on every piece, no soft contact blur.
      halftoneShadow(this.floor.material, this.dot)
      this.floor.material.opacity = 0.42
      this.floor.material.color.set('#B4471A')
      this.contact.visible = false
      this.outline = outlineMaterial(0.0011)
      this.owned.add(this.outline)
    }
    if (look === 'riso') this.post = createRiso(this.renderer, this.scene, this.camera)
    if (look === 'ink') this.post = createInk(this.renderer, this.scene, this.camera)
    this.owned.add(contactMap)
    this.scene.add(this.floor, this.root)
    this.root.add(this.contact, this.burger, this.lidHinge)
    this.burger.scale.setScalar(BURGER_SCALE)
    this.burger.position.y = HEEL_FLOOR
  }

  /** Loads every GLB, builds the carton rig and the nine layers. */
  async load(urls: Record<FileName, string>) {
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
    const names = Object.keys(urls) as FileName[]
    const gltfs = await Promise.all(names.map(name => loader.loadAsync(urls[name]).then(gltf => [name, gltf] as const)))
    if (this.disposed) {
      gltfs.forEach(([, gltf]) => gltf.scene.traverse(object => this.release(object)))
      return
    }
    const anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy())
    const meshes = {} as Record<FileName, THREE.Mesh[]>
    for (const [name, gltf] of gltfs) {
      meshes[name] = []
      gltf.scene.traverse(object => {
        if (!(object instanceof THREE.Mesh)) return
        const source = object.material as THREE.MeshStandardMaterial
        for (const texture of [source.map, source.normalMap, source.roughnessMap]) {
          if (texture) { texture.anisotropy = anisotropy; this.owned.add(texture) }
        }
        object.material = finish(name, source)
        if (object.material !== source) source.dispose()
        this.owned.add(object.geometry)
        object.castShadow = true
        object.receiveShadow = true
        meshes[name].push(object)
      })
    }

    // Compressed meshes carry their dequantising scale and offset in the node transform, so every
    // mesh keeps its full matrix from the file, re-expressed inside our own rig.
    for (const [, gltf] of gltfs) gltf.scene.updateMatrixWorld(true)
    const placed = (mesh: THREE.Mesh, parentInverse = new THREE.Matrix4()) => {
      const copy = mesh.clone(false)
      copy.matrix.multiplyMatrices(parentInverse, mesh.matrixWorld)
      copy.matrix.decompose(copy.position, copy.quaternion, copy.scale)
      return copy
    }

    // The carton is stretched upward; the lid turns on a hinge at the back top edge.
    for (const mesh of meshes.carton) {
      this.owned.add(mesh.material as THREE.Material)
      if (this.carton === 'red') {
        mesh.material = printOutside(mesh.material as THREE.MeshStandardMaterial, mesh.geometry, '#DA291C')
        this.owned.add(mesh.material)
      }
      const stretch = new THREE.Group()
      stretch.scale.set(1, CARTON_STRETCH, 1)
      if (mesh.name === 'carton_lid') {
        this.lidHinge.position.set(HINGE.x, HINGE.y * CARTON_STRETCH, HINGE.z)
        stretch.add(...this.edged(placed(mesh, new THREE.Matrix4().makeTranslation(-HINGE.x, -HINGE.y, -HINGE.z)), 0.7))
        this.lidHinge.add(stretch)
      } else {
        stretch.add(...this.edged(placed(mesh), 0.7))
        this.root.add(stretch)
      }
    }

    // Nine layers. Repeated pieces share geometry but own their material, so each can dim alone.
    this.pieces = LAYERS.map((layer, index) => {
      const source = meshes[layer.asset][0]
      const mesh = placed(source)
      mesh.castShadow = mesh.receiveShadow = true
      mesh.userData.layer = index
      const spin = new THREE.Group()
      const holder = new THREE.Group()
      spin.add(...this.edged(mesh, layer.asset === 'dressing' ? 0.6 : 1))
      // The focus edge: a band of colour around the layer's silhouette, grown in the detail view.
      const edgeWidth = { value: 0 }
      // Pushed behind the layer, so the edge only rims the silhouette.
      const edgeMaterial = outlineMaterial(edgeWidth, EDGE_COLOURS[this.focusEdge], 0.002)
      this.owned.add(edgeMaterial)
      const edge = new THREE.Mesh(mesh.geometry, edgeMaterial)
      edge.position.copy(mesh.position)
      edge.quaternion.copy(mesh.quaternion)
      edge.scale.copy(mesh.scale)
      edge.visible = false
      edge.raycast = () => {}
      spin.add(edge)
      holder.add(spin)
      this.burger.add(holder)
      return { holder, spin, mesh, edge, edgeWidth }
    })
    for (const name of names) {
      if (name === 'carton') continue
      for (const mesh of meshes[name]) this.owned.add(mesh.material as THREE.Material)
    }
  }

  /** Uploads textures and compiles shaders before the first reveal, so it does not hitch. */
  async warm() {
    this.scene.traverse(object => {
      if (object instanceof THREE.Mesh) {
        const material = object.material as THREE.MeshStandardMaterial
        for (const texture of [material.map, material.normalMap, material.roughnessMap]) if (texture) this.renderer.initTexture(texture)
      }
    })
    await this.renderer.compileAsync(this.scene, this.camera)
  }

  /** Places the nine layers: explode poses, turn about the vertical axis, per-layer dimming. */
  /** Places the nine layers; `focus[i]` (0 to 1) enlarges a layer about its middle and draws its edge. */
  setPose(poses: Pose[], angle: number, focus: number[]) {
    this.pieces.forEach((piece, i) => {
      const pose = poses[i]
      const size = 1 + (FOCUS_SCALE - 1) * focus[i]
      const height = LAYERS[i].height * pose.squash
      piece.holder.position.y = pose.y - height * (size - 1) / 2
      piece.holder.quaternion.setFromAxisAngle(RIGHT, THREE.MathUtils.degToRad(pose.tilt))
      piece.spin.rotation.y = THREE.MathUtils.degToRad(angle + LAYERS[i].yaw)
      piece.spin.scale.set(size, pose.squash * size, size)
      const reach = LAYERS[i].asset === 'dressing' ? 0.7 : 1
      piece.edgeWidth.value = FOCUS_EDGE * reach * focus[i]
      piece.edge.visible = focus[i] > 0.01
    })
  }

  setLid(p: number) {
    this.lidHinge.rotation.x = LID_OPEN * p
  }

  /** The entrance: the whole carton sets down and squashes slightly on landing. */
  setDrop(drop: number, squash: number) {
    this.root.position.set(0, drop, 0)
    this.root.scale.set(1, 1 - squash, 1)
    this.contact.material.opacity = 0.55 * (1 - Math.min(1, drop / 0.02))
  }

  /** The order flight: moves, shrinks and turns the whole carton, on top of the drop. */
  setFlight(x: number, y: number, z: number, scale: number, spin: number) {
    this.root.position.x += x
    this.root.position.y += y
    this.root.position.z += z
    this.root.scale.multiplyScalar(scale)
    this.root.rotation.y = spin
    if (scale < 1) this.contact.material.opacity = 0
  }

  /** The world point under a canvas position, on the plane through the carton that faces the camera. */
  worldAt(x: number, y: number) {
    this.raycaster.setFromCamera(new THREE.Vector2(x / this.width * 2 - 1, 1 - y / this.height * 2), this.camera)
    const normal = this.camera.getWorldDirection(new THREE.Vector3())
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(normal, new THREE.Vector3(0, 0.045, 0))
    return this.raycaster.ray.intersectPlane(plane, new THREE.Vector3()) ?? new THREE.Vector3(0, 0.3, 0)
  }

  /** The camera framing for the current lid, explode and detail progress. */
  frame(lid: number, apart: number, detail: number, detailY: number): Frame {
    const set = FRAMES[this.phone ? 'phone' : 'desktop']
    let frame = blend(set.closed, set.open, ease(lid))
    frame = blend(frame, set.apart, ease(apart))
    if (detail > 0) frame = blend(frame, { ...set.detail, targetY: Math.min(0.16, Math.max(0.11, detailY)) }, ease(detail))
    return frame
  }

  /** Points the camera for a frame, keeping it above the crown's underside so the flat base never shows. */
  aim(frame: Frame, crownBase: number) {
    const distance = frame.height / (2 * Math.tan(THREE.MathUtils.degToRad(FOV / 2)))
    const lowest = Math.asin(Math.min(1, Math.max(-1, (crownBase + 0.012 - frame.targetY) / distance)))
    const elevation = Math.max(THREE.MathUtils.degToRad(frame.elevation), lowest)
    this.camera.position.set(
      distance * Math.cos(elevation) * Math.sin(AZIMUTH),
      frame.targetY + distance * Math.sin(elevation),
      distance * Math.cos(elevation) * Math.cos(AZIMUTH))
    this.camera.lookAt(0, frame.targetY, 0)
    const offset = (0.5 - frame.anchor) * this.width
    this.camera.setViewOffset(this.width, this.height, offset, (frame.raise ?? 0) * this.height, this.width, this.height)
    this.camera.updateMatrixWorld()
  }

  /** Screen position, in canvas pixels, of a point in the burger's own space. */
  project(x: number, y: number, z = 0) {
    const point = new THREE.Vector3(x, y, z)
    this.burger.updateWorldMatrix(true, false)
    this.burger.localToWorld(point)
    point.project(this.camera)
    return { x: (point.x + 1) / 2 * this.width, y: (1 - point.y) / 2 * this.height }
  }

  /** The rightmost point of a layer's silhouette at mid-height, where its label attaches. */
  anchor(index: number) {
    const piece = this.pieces[index]
    const layer = LAYERS[index]
    if (!piece) return { x: 0, y: 0 }
    const mid = piece.holder.position.y + layer.height * piece.spin.scale.y / 2
    return this.project(RIGHT.x * layer.radius, mid, RIGHT.z * layer.radius)
  }

  /** The burger layer under a canvas point, if any. */
  pick(x: number, y: number) {
    this.raycaster.setFromCamera(new THREE.Vector2(x / this.width * 2 - 1, 1 - y / this.height * 2), this.camera)
    const hit = this.raycaster.intersectObjects(this.pieces.map(piece => piece.mesh), false)[0]
    return hit ? hit.object.userData.layer as number : -1
  }

  /** Pixels per metre at the burger's centre, for gestures that follow the finger. */
  scale() {
    const a = this.project(0, 0.1), b = this.project(0, 0.2)
    return Math.abs(a.y - b.y) / 0.1 * BURGER_SCALE
  }

  resize(width: number, height: number, pixelRatio: number) {
    this.width = Math.max(1, width)
    this.height = Math.max(1, height)
    this.renderer.setPixelRatio(pixelRatio)
    this.renderer.setSize(this.width, this.height, false)
    this.camera.aspect = this.width / this.height
    this.camera.updateProjectionMatrix()
    this.dot.value = 6 * pixelRatio
    this.post?.setSize(this.width, this.height, pixelRatio)
  }

  /** The mesh, plus its paper edge in the sticker look (thinner for shredded lettuce and the box). */
  private edged(mesh: THREE.Mesh, scale = 1): THREE.Object3D[] {
    if (!this.outline) return [mesh]
    const material = scale === 1 ? this.outline : outlineMaterial(0.0011 * scale)
    if (material !== this.outline) this.owned.add(material)
    const edge = new THREE.Mesh(mesh.geometry, material)
    edge.position.copy(mesh.position)
    edge.quaternion.copy(mesh.quaternion)
    edge.scale.copy(mesh.scale)
    edge.raycast = () => {}
    return [mesh, edge]
  }

  render() {
    if (this.post) this.post.render()
    else this.renderer.render(this.scene, this.camera)
  }

  private release(object: THREE.Object3D) {
    if (!(object instanceof THREE.Mesh)) return
    object.geometry.dispose()
    const material = object.material as THREE.MeshStandardMaterial
    for (const texture of [material.map, material.normalMap, material.roughnessMap, material.metalnessMap]) texture?.dispose()
    material.dispose()
  }

  dispose() {
    this.disposed = true
    this.owned.forEach(item => item.dispose())
    this.owned.clear()
    this.floor.geometry.dispose()
    this.floor.material.dispose()
    this.contact.geometry.dispose()
    this.contact.material.dispose()
    this.post?.dispose()
    this.environment.dispose()
    this.renderer.dispose()
    this.renderer.forceContextLoss()
  }
}

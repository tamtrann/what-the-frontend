import { gsap } from 'gsap'
import * as THREE from 'three'
import type { Content, Floor, NeedId, RoomId } from './content'
import { Home, KNEE, FLOORS } from './home'
import { pickTier, type Tier } from './look'
import { Stage, shotFor, type Rect, type Shot } from './stage'

/**
 * The page controller. It owns the overlay stage, draws the home live on the listing's stage, prints
 * the room tiles from the same scene, and plays the motion:
 * - Walls down: the roof lifts off and pops, then the walls slide into their bases in a wave from the
 *   camera's side, while the camera rises; Walls up plays it back, far walls first.
 * - Ground: the upper storey peels up about its back edge and pops away, and the ground floor's walls go
 *   down; Upstairs drops it back on.
 * - A room: the camera eases in, the ring grows on the room's cut walls, its furniture hops and glows,
 *   and the needs it meets fill on the card.
 * - Dragging the stage turns the lot; letting go springs to the nearest corner, carried by the throw.
 * - Reserve: the home closes up around its guests (the walls stand far side first, the upper storey
 *   and the roof drop back on), the camera pulls back to the lot and the house hops once.
 * Every motion runs on GSAP, so Studio can seek it.
 */

export type HomeState = {
  walls: 'up' | 'down'
  floor: Floor
  room: RoomId | null
  /** 0 to 3: the corner the camera looks from, a quarter turn apart. */
  corner: number
  checkIn: number | null
  checkOut: number | null
  met: NeedId[]
  /** The dates are reserved. A new date starts a new search and lets the booking go. */
  booked: boolean
}

export type HomeApi = {
  ready: Promise<void>
  setWalls(walls: 'up' | 'down'): void
  setFloor(floor: Floor): void
  selectRoom(room: RoomId | null): void
  /** Turns the lot a quarter turn per step. */
  turn(step: number): void
  pickDate(day: number): void
  /** Reserves the picked dates, once both are set. */
  reserve(): void
  orbit: {
    /** Takes hold of the lot. */
    grab(): void
    /** Moves the hold `dx` pixels from where it was taken (left turns the lot toward the next corner). */
    drag(dx: number): void
    /** Lets go, with a velocity in pixels per second. */
    release(velocity?: number): void
  }
  /** Where a room's middle sits on screen now, for a pointer to tap. */
  roomAt(id: RoomId): { x: number; y: number } | null
  /** Shows the empty first frame the opening plays from, or fills it at once. */
  setEmpty(on: boolean): void
  /** Plays the opening: the plinth rises, the house drops in and the garden pops. */
  intro(): void
  /** A pressed look on whatever matches `selector`, for scripted taps. */
  press(selector: string): void
  state(): HomeState & { moving: boolean; yaw: number }
}

export type HomeHooks = {
  /** Commits a new state to the page, synchronously. */
  setState(state: HomeState): void
}

/** The camera's corners: the house front faces +z, so -45° looks from the front left. */
export const CORNERS = [-45, 45, 135, 225]
/** Camera elevation for each framing, degrees. */
const ELEVATION = { lot: 32, cutaway: 46, room: 54 }
/** How each tile frames its room. */
const TILE_ELEVATION = 50
/** Stills rendered from this page's own scene, shown when WebGL is unavailable (see `debug.fallbacks`). */
const FALLBACKS = import.meta.glob<string>('./assets/fallback/*.webp', { eager: true, query: '?url', import: 'default' })
const fallbackUrl = (name: string) => FALLBACKS[`./assets/fallback/${name}.webp`]
/** The stage still for a state: a lit room, the cut-away storey, or the whole lot. */
const stillFor = (s: HomeState) => (s.room === 'main' || s.room === 'living' ? `stage-${s.room}` : s.floor === 'ground' ? 'stage-ground' : s.walls === 'down' ? 'stage-upper' : 'stage-lot')

/** The release spring for a drag (unit mass): a little overshoot, settled in about half a second. */
const SPRING = { k: 320, c: 30 }

const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const mod = (n: number, m: number) => ((n % m) + m) % m
const cornerOf = (yaw: number) => mod(Math.round((yaw + 45) / 90), 4)
/** The nearest corner yaw to `yaw`, keeping its winding. */
const snapYaw = (yaw: number) => Math.round((yaw + 45) / 90) * 90 - 45

type Fit = { focus: THREE.Vector3; radius: number }

export function createHome(root: HTMLElement, canvas: HTMLCanvasElement, initial: HomeState, hooks: HomeHooks, content: Content, options: { pixelRatio?: number; tier?: Tier; intro?: boolean } = {}) {
  const query = new URLSearchParams(location.search)
  const tier = options.tier ?? pickTier()
  const reduced = query.has('reduce') || window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const d = reduced ? 0.01 : 1
  let stage: Stage | null = null
  let home: Home | null = null
  let state: HomeState = { ...initial, met: [...initial.met] }
  let disposed = false
  let raf = 0
  let manual = false

  // Ask for the fonts first, so they download while the home is built.
  const fonts = Promise.all(['800 16px "Be Vietnam Pro"', '700 16px "Be Vietnam Pro"', '600 16px "Be Vietnam Pro"', '500 16px "Be Vietnam Pro"'].map(f => document.fonts.load(f)))
  const loadTimes: Record<string, number> = {}
  const t0 = performance.now()
  const mark = (name: string) => { loadTimes[name] = Math.round(performance.now() - t0) }
  try {
    if (query.get('webgl') === '0') throw Error('WebGL off for QA')
    stage = new Stage(canvas, tier, options.pixelRatio)
    mark('stage')
  } catch {
    root.dataset.webgl = 'off'
  }
  if (stage) {
    home = new Home()
    mark('home')
    stage.add('home', home)
  }

  const q = <T extends Element = HTMLElement>(selector: string) => root.querySelector<T>(selector)

  /* ------------------------------------------------------------ pose */

  /** The camera: yaw (unbounded, degrees; the drag adds to it) and elevation. */
  const view = { yaw: CORNERS[state.corner % 4], elevation: ELEVATION.lot }
  /**
   * The framing blends from a snapshot of the last drawn framing to the live framing of the current
   * state, so a move keeps tracking while the lot turns.
   */
  const cam = { blend: 1, from: null as Fit | null }
  let drawn: Fit | null = null

  const elevationFor = (s: HomeState) => (s.room && s.room !== 'pool' ? ELEVATION.room : s.room === 'pool' || s.walls === 'down' || s.floor === 'ground' ? ELEVATION.cutaway : ELEVATION.lot)

  /** Poses the home for a state at once. */
  function poseFor(s: HomeState) {
    if (!home) return
    const p = home.pose
    const down = s.walls === 'down' ? 1 : 0
    p.peel = s.floor === 'ground' ? 1 : 0
    p.roof = down || s.floor === 'ground' ? 1 : 0
    p.walls.upper = down
    p.walls.ground = s.floor === 'ground' ? down : 0
    for (const floor of ['ground', 'upper'] as Floor[]) for (const w of home.storeys[floor].walls) w.t = p.walls[floor]
    p.ring = s.room
    p.ringGrow = s.room ? 1 : 0
    p.lit = s.room && s.room !== 'pool' ? s.room : null
    p.glow = p.lit ? 1 : 0
    p.hop = 0
  }

  function placeInstantly() {
    poseFor(state)
    view.yaw = CORNERS[state.corner % 4]
    view.elevation = elevationFor(state)
    cam.blend = 1
    cam.from = null
    home?.apply()
  }

  /* ------------------------------------------------------------ framing */

  function snapped(r: DOMRect): Rect {
    const dpr = stage?.pixelRatio ?? 1
    const snap = (v: number) => Math.ceil(v * dpr - 0.5 - 1e-3) / dpr
    return { x: snap(r.left), y: snap(r.top), w: Math.round(r.width * dpr) / dpr, h: Math.round(r.height * dpr) / dpr }
  }

  const axes = (yawDeg: number, elevationDeg: number) => {
    const yaw = THREE.MathUtils.degToRad(yawDeg)
    const el = THREE.MathUtils.degToRad(elevationDeg)
    return {
      right: new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw)),
      up: new THREE.Vector3(-Math.sin(el) * Math.sin(yaw), Math.cos(el), -Math.sin(el) * Math.cos(yaw)),
      toward: new THREE.Vector3(Math.sin(yaw) * Math.cos(el), Math.sin(el), Math.cos(yaw) * Math.cos(el)),
    }
  }

  /** The framing that fits `points` in `rect` for a view, with `margin` to spare on each side. */
  function fit(rect: { w: number; h: number }, yaw: number, elevation: number, points: readonly THREE.Vector3[], margin: number): Fit {
    const { right, up } = axes(yaw, elevation)
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity
    for (const p of points) {
      const sx = p.dot(right)
      const sy = p.dot(up)
      x0 = Math.min(x0, sx); x1 = Math.max(x1, sx)
      y0 = Math.min(y0, sy); y1 = Math.max(y1, sy)
    }
    const w = (x1 - x0) / (1 - 2 * margin)
    const h = (y1 - y0) / (1 - 2 * margin)
    const min = Math.min(rect.w, rect.h)
    return {
      radius: Math.max((w * min) / rect.w, (h * min) / rect.h) / 2,
      focus: right.multiplyScalar((x0 + x1) / 2).add(up.multiplyScalar((y0 + y1) / 2)),
    }
  }

  /**
   * The framing for a state: the whole lot (sized for the widest corner, so turning never breathes),
   * the lot cut away at a storey, or one room.
   */
  function framingFor(s: HomeState, rect: { w: number; h: number }, yaw: number, elevation: number): Fit {
    if (!home) return { focus: new THREE.Vector3(), radius: 9 }
    const phone = rect.w < 600
    if (s.room) {
      const base = s.room === 'pool' ? home.roomPoints('pool', 0.4) : home.roomPoints(s.room)
      const pts = s.room === 'main' ? mainPoints ??= [...base, ...home.poolPoints().slice(0, 1), home.poolCorner()] : base
      return fit(rect, yaw, elevation, pts, phone ? 0.05 : 0.08)
    }
    const top = s.walls === 'down' || s.floor === 'ground' ? FLOORS[s.floor] + KNEE + 0.4 : 7.9
    const pts = home.lotPoints(top)
    const margin = phone ? 0.02 : 0.025
    const here = fit(rect, yaw, elevation, pts, margin)
    // The widest corner is the same for every frame of a move: keep it.
    const key = `${top}|${rect.w}|${rect.h}|${elevation.toFixed(2)}|${margin}`
    let widest = widestCache.get(key)
    if (widest === undefined) {
      widest = Math.max(...CORNERS.map(c => fit(rect, c, elevation, pts, margin).radius))
      if (widestCache.size > 400) widestCache.clear()
      widestCache.set(key, widest)
    }
    return { focus: here.focus, radius: widest * (s.walls === 'down' ? 0.97 : 1) }
  }

  const widestCache = new Map<string, number>()
  /** The main bedroom's framing points, with the pool's near corner. */
  let mainPoints: THREE.Vector3[] | undefined
  let lastShot: Shot | null = null

  /** The part of the stage the lot is framed in: clear of the floor chip above and the tool tray below. */
  function safeArea(rect: Rect) {
    const phone = rect.w < 600
    const top = phone ? 48 : 60
    const bottom = phone ? 74 : 92
    return { top, w: rect.w, h: Math.max(40, rect.h - top - bottom) }
  }

  function pageShot(): Shot | null {
    const el = q('.wd-stage-view')
    if (!el || !home) return null
    const rect = snapped(el.getBoundingClientRect())
    const safe = safeArea(rect)
    let f = framingFor(state, safe, view.yaw, view.elevation)
    if (cam.from && cam.blend < 1) {
      const k = cam.blend
      f = { focus: cam.from.focus.clone().lerp(f.focus, k), radius: Math.exp(lerp(Math.log(cam.from.radius), Math.log(f.radius), k)) }
    }
    drawn = { focus: f.focus.clone(), radius: f.radius }
    home.focus.copy(f.focus)
    home.radius = f.radius
    lastShot = shotFor(rect, { cx: 0.5, cy: (safe.top + safe.h / 2) / rect.h, size: Math.min(safe.w, safe.h) / Math.min(rect.w, rect.h), yaw: view.yaw, elevation: view.elevation })
    return lastShot
  }

  /** Where the camera stands, far out along its view: what the wave orders walls by. */
  const cameraPoint = () => axes(view.yaw, view.elevation).toward.multiplyScalar(60)

  /* ------------------------------------------------------------ printing */

  /** Prints each room tile: the home posed on that room, cut away, from the tile's own corner. */
  function printTiles() {
    if (!stage || !home) return
    const slots = root.querySelectorAll<HTMLCanvasElement>('canvas[data-print]')
    for (const slot of slots) {
      slot.style.width = ''
      slot.style.height = ''
    }
    const saved = savePose()
    for (const slot of slots) {
      const r = slot.getBoundingClientRect()
      if (r.width < 2 || r.height < 2) continue
      const id = slot.dataset.print as RoomId
      const floor = content.rooms.find(x => x.id === id)?.floor
      const s: HomeState = { ...state, room: id, walls: 'down', floor: floor === 'ground' ? 'ground' : 'upper' }
      if (id === 'pool') Object.assign(s, { walls: 'up', floor: 'upper' })
      poseFor(s)
      Object.assign(home.pose.intro, { plinth: 1, drop: 0, squash: 0, props: 2 })
      home.pose.ringGrow = 0
      home.apply()
      const yaw = id === 'main' || id === 'pool' ? 45 : id === 'bath' ? 135 : -45
      const local = { x: 0, y: 0, w: r.width, h: r.height }
      const f = framingFor(s, local, yaw, TILE_ELEVATION)
      home.focus.copy(f.focus)
      home.radius = f.radius
      stage.print('home', shotFor(local, { cx: 0.5, cy: 0.5, size: 1, yaw, elevation: TILE_ELEVATION }), r.width, r.height, slot.dataset.bg ?? '#F4F2EC', slot)
      slot.style.width = `${r.width}px`
      slot.style.height = `${r.height}px`
    }
    restorePose(saved)
    stage.clear()
  }

  /** Every animated value of the pose, so a print can borrow the home and give it back unchanged. */
  function savePose() {
    if (!home) return null
    const p = home.pose
    return {
      pose: { ...p, walls: { ...p.walls }, intro: { ...p.intro } },
      walls: (['ground', 'upper'] as Floor[]).map(f => home!.storeys[f].walls.map(w => w.t)),
    }
  }
  function restorePose(saved: ReturnType<typeof savePose>) {
    if (!home || !saved) return
    Object.assign(home.pose, { ...saved.pose, walls: { ...saved.pose.walls }, intro: { ...saved.pose.intro } })
    ;(['ground', 'upper'] as Floor[]).forEach((f, i) => home!.storeys[f].walls.forEach((w, j) => (w.t = saved.walls[i][j])))
    home.apply()
  }

  /* ------------------------------------------------------------ the frame */

  /** While the shaders compile the home is posed in every look at once: nothing may draw it then. */
  let warming = false

  function draw() {
    if (!stage || !home || disposed || warming) return
    stage.clear()
    home.apply()
    const shot = pageShot()
    const el = q('.wd-stage-view')
    if (shot && el) stage.draw('home', shot, snapped(el.getBoundingClientRect()), undefined, Math.min(1, Math.max(0, home.pose.intro.plinth)))  // the ground shadow grows with the plinth
  }

  /** The running state motion (walls, roof, storey, room, camera), the orbit settle and the opening. */
  let tl: gsap.core.Timeline | null = null
  let orbit: gsap.core.Tween | null = null
  let opening: gsap.core.Timeline | null = null

  const busy = () => !manual && (!!tl?.isActive() || !!orbit?.isActive() || !!opening?.isActive() || !!grip || gsap.isTweening(view))

  /** QA: the last frame's main-thread cost and the last tile print pass, milliseconds. */
  const timing = { frame: 0, prints: 0 }

  function frame() {
    raf = 0
    if (disposed) return
    const started = performance.now()
    draw()
    timing.frame = performance.now() - started
    if (busy()) schedule()
  }
  function schedule() {
    if (!raf && !disposed) raf = requestAnimationFrame(frame)
  }

  function layout() {
    if (stage) {
      // A print borrows the home: let every motion land first.
      tl?.progress(1)
      orbit?.progress(1)
      stage.layout({ w: window.innerWidth, h: window.innerHeight })
      const started = performance.now()
      printTiles()
      timing.prints = performance.now() - started
    }
    draw()
  }

  /* ------------------------------------------------------------ motion */

  function newTimeline() {
    // A new move takes over from wherever the last one is: every tween starts from current values.
    tl?.kill()
    const t = gsap.timeline({ onUpdate: schedule, onComplete: schedule })
    tl = t
    if (manual) t.pause()
    return t
  }

  function commit(next: HomeState) {
    state = { ...next, met: [...next.met] }
    hooks.setState(state)
    schedule()
  }

  /** The camera eases from wherever it is to the current state's framing. */
  function moveCamera(t: gsap.core.Timeline, at: number, duration: number, ease = 'power2.inOut') {
    // The state is already committed: hold the framing drawn last until the move starts.
    cam.from = drawn ? { focus: drawn.focus.clone(), radius: drawn.radius } : null
    cam.blend = 0
    t.to(cam, { blend: 1, duration: duration * d, ease }, at * d)
    t.to(view, { elevation: elevationFor(state), duration: duration * d, ease }, at * d)
  }

  /**
   * The walls of a storey go down in a wave from the camera's side (or come up, far side first).
   * Returns when the last wall lands, seconds from `at`.
   */
  function wave(t: gsap.core.Timeline, floor: Floor, down: boolean, at: number, spread = [0.12, 0.55]) {
    if (!home) return at
    const order = home.waveOrder(floor, cameraPoint())
    if (!down) order.reverse()
    const n = order.length
    const [s0, s1] = spread
    let end = at
    order.forEach((w, i) => {
      // The gaps shrink as the wave runs, so it gathers pace.
      const start = at + s0 + (s1 - s0) * Math.pow(n > 1 ? i / (n - 1) : 0, 0.7)
      const dur = 0.34
      t.to(w, { t: down ? 1 : 0, duration: dur * d, ease: down ? 'power2.in' : 'power2.out' }, start * d)
      end = Math.max(end, start + dur)
    })
    t.to(home.pose.walls, { [floor]: down ? 1 : 0, duration: (end - at) * d, ease: 'none' }, at * d)
    return end
  }

  /** The roof lifts off and pops (or pops back and settles). */
  function roofTo(t: gsap.core.Timeline, off: boolean, at: number) {
    if (!home || Math.abs(home.pose.roof - (off ? 1 : 0)) < 0.001) return at
    t.to(home.pose, { roof: off ? 1 : 0, duration: 0.42 * d, ease: 'none' }, at * d)
    return at + 0.42
  }

  /** The upper storey peels off (or drops back on). */
  function peelTo(t: gsap.core.Timeline, off: boolean, at: number) {
    if (!home) return at
    t.to(home.pose, { peel: off ? 1 : 0, duration: 0.5 * d, ease: 'none' }, at * d)
    return at + 0.5
  }

  /** The ring shrinks and the room's light goes out. */
  function clearRoom(t: gsap.core.Timeline, at: number) {
    if (!home) return at
    const p = home.pose
    if (p.ringGrow < 0.001 && p.glow < 0.001) return at
    t.to(p, { ringGrow: 0, glow: 0, hop: 0, duration: 0.18 * d, ease: 'power2.in' }, at * d)
    t.call(() => { p.ring = null; p.lit = null }, [], (at + 0.18) * d)
    return at + 0.18
  }

  function setWalls(walls: 'up' | 'down') {
    if (walls === state.walls && !tl?.isActive()) return
    const floor = state.floor
    commit({ ...state, walls, room: walls === 'up' ? null : state.room })
    if (!home) return
    const t = newTimeline()
    t.data = 'walls'
    if (walls === 'down') {
      clearRoom(t, 0)
      if (floor === 'upper') roofTo(t, true, 0)
      wave(t, floor, true, 0)
      moveCamera(t, 0.08, 0.8)
    } else {
      clearRoom(t, 0)
      const end = wave(t, floor, false, 0, [0, 0.3])
      if (floor === 'upper') roofTo(t, false, Math.max(0.35, end - 0.25))
      moveCamera(t, 0.1, 0.8)
    }
  }

  function setFloor(floor: Floor) {
    if (floor === state.floor) return
    const walls = state.walls
    commit({ ...state, floor, room: null })
    if (!home) return
    const t = newTimeline()
    t.data = 'floor'
    clearRoom(t, 0)
    if (floor === 'ground') {
      const at = home.pose.roof < 0.999 ? roofTo(t, true, 0) - 0.12 : 0
      peelTo(t, true, at)
      if (walls === 'down') wave(t, 'ground', true, at + 0.13, [0.12, 0.57])
      moveCamera(t, at + 0.1, 0.7)
    } else {
      const end = walls === 'down' ? wave(t, 'ground', false, 0, [0, 0.06]) : 0
      // The ground walls stand first, so the storey lands on them.
      const at = Math.max(0.12, end - 0.2)
      peelTo(t, false, at)
      if (walls === 'up') roofTo(t, false, at + 0.4)
      moveCamera(t, 0.05, 0.75)
    }
  }

  const metBy = (room: RoomId | null) => content.needs.filter(n => n.room === room).map(n => n.id)

  function selectRoom(room: RoomId | null) {
    if (room === state.room) room = null
    const info = content.rooms.find(r => r.id === room)
    const floor: Floor = info?.floor === 'ground' ? 'ground' : info?.floor === 'upper' ? 'upper' : state.floor
    const needsWalls = !!room && room !== 'pool'
    const before = state
    const next: HomeState = { ...state, room, floor, walls: needsWalls ? 'down' : state.walls }
    commit(next)
    if (!home) {
      commit({ ...next, met: [...new Set([...state.met, ...metBy(room)])] })
      return
    }
    const p = home.pose
    const t = newTimeline()
    t.data = 'room'
    let at = clearRoom(t, 0)
    // Get to the room's storey with its walls down first.
    if (floor !== before.floor) {
      if (floor === 'ground') {
        const r = p.roof < 0.999 ? roofTo(t, true, 0) - 0.12 : 0
        peelTo(t, true, r)
        at = wave(t, 'ground', true, r + 0.13, [0.12, 0.57]) - 0.25
      } else {
        const end = before.walls === 'down' ? wave(t, 'ground', false, 0, [0, 0.06]) : 0
        at = peelTo(t, false, Math.max(0.12, end - 0.2))
        if (!needsWalls && before.walls === 'up') roofTo(t, false, at - 0.1)
      }
    } else if (needsWalls && before.walls === 'up') {
      if (floor === 'upper') roofTo(t, true, 0)
      at = wave(t, floor, true, 0) - 0.3
    }
    at = Math.max(at, 0)
    moveCamera(t, 0, Math.max(0.85, at + 0.55), 'power2.inOut')
    if (!room) return
    t.call(() => { p.ring = room; p.lit = needsWalls ? room : null; p.ringGrow = 0; p.glow = 0; p.hop = 0 }, [], at * d)
    t.to(p, { ringGrow: 1, duration: 0.4 * d, ease: 'back.out(1.6)' }, at * d)
    if (needsWalls) {
      t.to(p, { glow: 1, duration: 0.5 * d, ease: 'power2.out' }, (at + 0.05) * d)
      t.to(p, { hop: 1, duration: 0.1 * d, ease: 'power2.out' }, (at + 0.05) * d)
      t.to(p, { hop: 0, duration: 0.5 * d, ease: 'elastic.out(1, 0.4)' }, (at + 0.15) * d)
    }
    // The card ticks the needs this room meets as the room lights.
    const met = [...new Set([...state.met, ...metBy(room)])]
    if (met.length !== state.met.length) t.call(() => commit({ ...state, met }), [], (at + 0.35) * d)
  }

  /** Reserving closes the home up: every storey back on, walls up, roof down, then a hop. */
  function reserve() {
    if (state.checkIn === null || state.checkOut === null || state.booked) return
    const before = state
    commit({ ...state, booked: true, room: null, walls: 'up', floor: 'upper' })
    if (!home) return
    const t = newTimeline()
    t.data = 'booked'
    let at = clearRoom(t, 0)
    if (before.floor === 'ground') {
      const end = before.walls === 'down' ? wave(t, 'ground', false, at, [0, 0.06]) : at
      at = peelTo(t, false, Math.max(0.12, end - 0.2)) - 0.1
    }
    const end = before.walls === 'down' ? wave(t, 'upper', false, at, [0, 0.3]) : at
    const landed = roofTo(t, false, Math.max(at + 0.35, end - 0.25))
    moveCamera(t, 0.1, 0.9)
    // The house settles onto its plinth as in the opening, a little softer.
    const i = home.pose.intro
    t.to(i, { squash: 0.06, duration: 0.06 * d, ease: 'power2.out' }, landed * d)
    t.to(i, { squash: 0, duration: 0.45 * d, ease: 'elastic.out(1, 0.45)' }, (landed + 0.06) * d)
  }

  /* ------------------------------------------------------------ turning the lot */

  /** Springs the yaw to `target` from its current value and velocity (degrees per second). */
  let orbitTarget = view.yaw

  function settle(target: number, v0: number, critical = false) {
    orbit?.kill()
    orbitTarget = target
    const x0 = view.yaw - target
    const w0 = Math.sqrt(SPRING.k)
    const zeta = critical ? 1 : SPRING.c / (2 * w0)
    const omega = critical ? 13 : w0
    const wd = omega * Math.sqrt(Math.max(1e-6, 1 - zeta * zeta))
    const B = (v0 + zeta * omega * x0) / wd
    const s = { t: 0 }
    const T = 0.9
    const at = (t: number) => {
      if (critical) return target + (x0 + (v0 + omega * x0) * t) * Math.exp(-omega * t)
      return target + Math.exp(-zeta * omega * t) * (x0 * Math.cos(wd * t) + B * Math.sin(wd * t))
    }
    if (reduced) {
      view.yaw = target
      schedule()
      return
    }
    orbit = gsap.to(s, {
      t: T, duration: T, ease: 'none',
      onUpdate: () => { view.yaw = at(s.t); schedule() },
      onComplete: () => { view.yaw = target; orbit = null; schedule() },
    })
    if (manual) orbit.pause()
  }

  function turn(step: number) {
    // Turns stack: a second tap while turning goes one corner further.
    const target = (orbit?.isActive() ? orbitTarget : snapYaw(view.yaw)) + step * 90
    settle(target, 0, true)
    commit({ ...state, corner: cornerOf(target) })
  }

  /** The drag: pixels per quarter turn, the yaw at the grab and the recent motion for the throw. */
  let grip: { yaw: number; pitch: number; dx: number; v: number; time: number } | null = null

  function pitch() {
    const w = q('.wd-stage-view')?.getBoundingClientRect().width ?? 800
    return Math.min(480, Math.max(220, w * 0.5))
  }

  function grab() {
    orbit?.kill()
    orbit = null
    grip = { yaw: view.yaw, pitch: pitch(), dx: 0, v: 0, time: performance.now() }
    root.dataset.turning = ''
    schedule()
  }

  function dragBy(dx: number, time = performance.now()) {
    if (!grip) return
    const dt = Math.max(1 / 240, (time - grip.time) / 1000)
    grip.v = lerp(grip.v, (dx - grip.dx) / dt, 0.5)
    grip.dx = dx
    grip.time = time
    // Left turns the lot toward the next corner.
    view.yaw = grip.yaw - (dx * 90) / grip.pitch
    schedule()
  }

  function release(velocity?: number) {
    if (!grip) return
    // A hold kept still before letting go has no throw left.
    const v = velocity ?? (performance.now() - grip.time > 100 ? 0 : grip.v)
    const vDeg = (-v * 90) / grip.pitch
    grip = null
    delete root.dataset.turning
    // A fling carries the lot at most about half a turn past where it was let go.
    const target = snapYaw(view.yaw + Math.max(-50, Math.min(50, vDeg * 0.12)))
    settle(target, vDeg)
    commit({ ...state, corner: cornerOf(target) })
  }

  /* ------------------------------------------------------------ pointer */

  let pointer: { id: number; x: number; y: number; dragging: boolean } | null = null
  let swallowClick = false
  const view$ = () => q('.wd-stage-view')

  const onDown = (e: PointerEvent) => {
    if (e.button !== 0 || !(e.target as Element).closest('.wd-stage-view')) return
    pointer = { id: e.pointerId, x: e.clientX, y: e.clientY, dragging: false }
  }
  const onMove = (e: PointerEvent) => {
    if (!pointer || e.pointerId !== pointer.id) return
    const dx = e.clientX - pointer.x
    const dy = e.clientY - pointer.y
    if (!pointer.dragging) {
      // Only a mostly sideways move turns the lot, so the page still scrolls on a phone.
      if (Math.abs(dx) < 6 || Math.abs(dx) < Math.abs(dy)) return
      pointer.dragging = true
      pointer.x = e.clientX
      view$()?.setPointerCapture(e.pointerId)
      grab()
      return
    }
    dragBy(dx, e.timeStamp || performance.now())
  }
  const onUp = (e: PointerEvent) => {
    if (!pointer || e.pointerId !== pointer.id) return
    const p = pointer
    pointer = null
    if (p.dragging) {
      swallowClick = true
      release()
      return
    }
    if (e.type === 'pointerup') tapAt(e.clientX, e.clientY)
  }
  const onClickCapture = (e: MouseEvent) => {
    if (swallowClick) {
      e.stopPropagation()
      e.preventDefault()
    }
    swallowClick = false
  }

  /** A tap on the stage picks the room under it; a tap on the lawn lets go of the room. */
  function tapAt(x: number, y: number) {
    if (!stage || !home || !lastShot) return
    const hit = stage.pick('home', lastShot, x, y, home.pickTargets(state.floor))
    const room = (hit?.object.userData.room as RoomId | undefined) ?? null
    if (room) selectRoom(room === state.room ? null : room)
    else if (state.room) selectRoom(null)
  }

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && state.room) {
      e.preventDefault()
      selectRoom(null)
    }
    if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && (e.target as Element).closest?.('.wd-stage-view')) {
      e.preventDefault()
      turn(e.key === 'ArrowLeft' ? -1 : 1)
    }
  }
  root.addEventListener('click', onClickCapture, true)
  root.addEventListener('pointerdown', onDown)
  root.addEventListener('pointermove', onMove)
  root.addEventListener('pointerup', onUp)
  root.addEventListener('pointercancel', onUp)
  root.addEventListener('keydown', onKey)

  /* ------------------------------------------------------------ the opening */

  function setEmpty(on: boolean) {
    if (on) root.dataset.empty = ''
    else delete root.dataset.empty
    if (!home) return
    if (on) {
      opening?.kill()
      opening = null
    }
    Object.assign(home.pose.intro, on ? { plinth: 0, drop: 40, squash: 0, props: 0 } : { plinth: 1, drop: 0, squash: 0, props: 2 })
    schedule()
  }

  /** The plinth rises, the house drops onto it and squashes, the garden pops in, then the tiles. */
  function playIntro() {
    if (!home || reduced) {
      setEmpty(false)
      return
    }
    setEmpty(true)
    const i = home.pose.intro
    const t = gsap.timeline({ onUpdate: schedule, onComplete: schedule })
    opening = t
    if (manual) t.pause()
    t.to(i, { plinth: 1, duration: 0.36, ease: 'back.out(1.6)' }, 0)
    t.fromTo(i, { drop: 3.2 }, { drop: 0, duration: 0.42, ease: 'power2.in', immediateRender: false }, 0.16)
    t.to(i, { squash: 0.08, duration: 0.06, ease: 'power2.out' }, 0.58)
    t.to(i, { squash: 0, duration: 0.45, ease: 'elastic.out(1, 0.45)' }, 0.64)
    t.to(i, { props: 2, duration: 1.4, ease: 'none' }, 0)
    t.call(() => {
      delete root.dataset.empty
      gsap.fromTo(root.querySelectorAll('.wd-tile canvas'), { y: -12, opacity: 0 }, { y: 0, opacity: 1, duration: 0.4, stagger: 0.05, ease: 'back.out(1.6)', clearProps: 'transform,opacity' })
    }, [], 0.95)
  }

  /* ------------------------------------------------------------ warm-up and stills */

  /**
   * Draws the home once in every look it can take (roof and storey mid-move, walls down, a lit room
   * with its ring and floor glow) into a corner that is cleared at once, so shaders compile at load
   * instead of stalling the first Walls down or room tap.
   */
  async function warmUp() {
    if (!stage || !home) return
    stage.layout({ w: window.innerWidth, h: window.innerHeight })
    warming = true
    const saved = savePose()
    const p = home.pose
    Object.assign(p, { roof: 0.4, peel: 0.4, ring: 'main', ringGrow: 1, lit: 'main', glow: 1, hop: 0.5 })
    Object.assign(p.intro, { plinth: 1, drop: 0, squash: 0, props: 2 })
    p.walls.ground = 0.5
    for (const f of ['ground', 'upper'] as Floor[]) home.storeys[f].walls.forEach(w => (w.t = 0.5))
    home.apply()
    await stage.compile('home')
    if (disposed) return
    const corner = { x: 0, y: 0, w: 64, h: 64 }
    const f = framingFor({ ...state, walls: 'down' }, corner, CORNERS[0], ELEVATION.cutaway)
    home.focus.copy(f.focus)
    home.radius = f.radius
    stage.draw('home', shotFor(corner, { cx: 0.5, cy: 0.5, size: 1, yaw: CORNERS[0], elevation: ELEVATION.cutaway }), corner, 'transparent')
    restorePose(saved)
    stage.clear()
    warming = false
  }

  /** Without WebGL the stage shows a still of the current state and each tile a still of its room. */
  function showFallbacks() {
    if (stage) return
    root.querySelectorAll<HTMLCanvasElement>('canvas[data-print]').forEach(slot => {
      const url = fallbackUrl(`tile-${slot.dataset.print}`)
      if (url) slot.style.backgroundImage = `url("${url}")`
    })
    const el = q('.wd-stage-view')
    const url = fallbackUrl(stillFor(state))
    if (el && url) el.style.backgroundImage = `url("${url}")`
  }

  /* ------------------------------------------------------------ lifecycle */

  placeInstantly()

  const ready = (async () => {
    await fonts
    await document.fonts.ready
    if (disposed) return
    mark('fonts')
    await warmUp()
    if (disposed) return
    mark('warm-up')
    layout()
    mark('layout')
    showFallbacks()
    root.dataset.loaded = ''
    if ((options.intro ?? true) && !query.has('still')) playIntro()
    schedule()
  })()

  const onResize = () => layout()
  window.addEventListener('resize', onResize)
  window.addEventListener('scroll', schedule, { passive: true })

  const api: HomeApi = {
    ready,
    setWalls,
    setFloor,
    selectRoom,
    turn,
    pickDate(day) {
      const { checkIn, checkOut } = state
      if (checkIn === null || checkOut !== null || day <= checkIn) commit({ ...state, checkIn: day, checkOut: null, booked: false })
      else commit({ ...state, checkOut: day, booked: false })
    },
    reserve,
    orbit: {
      grab,
      drag: (dx: number) => dragBy(dx),
      release,
    },
    roomAt(id) {
      if (!stage || !home || !lastShot) return null
      const p = stage.project('home', lastShot, home.centreOf(id), 0.1)
      return p ? { x: p.x, y: p.y } : null
    },
    setEmpty,
    intro: playIntro,
    press(selector) {
      const el = Array.from(root.querySelectorAll<HTMLElement>(selector)).find(e => e.getClientRects().length)
      if (el) gsap.fromTo(el, { scale: 1 }, { scale: 0.95, duration: 0.09 * d, yoyo: true, repeat: 1, ease: 'power2.out', clearProps: 'transform' })
    },
    state: () => ({ ...state, met: [...state.met], moving: !!tl?.isActive() || !!orbit?.isActive() || !!grip, yaw: view.yaw }),
  }

  /** QA: drives time by hand so frames can be frozen at exact moments. */
  const debug = {
    loadTimes,
    timing,
    home,
    stage,
    view,
    cam,
    lastShot: () => lastShot,
    /** Redraws with the camera at an exact yaw and elevation, for stills. */
    look(yaw: number, elevation?: number) {
      view.yaw = yaw
      if (elevation !== undefined) view.elevation = elevation
      draw()
    },
    manual(on: boolean) {
      manual = on
      for (const m of [tl, orbit, opening]) on ? m?.pause() : m?.resume()
      if (!on) schedule()
    },
    /** Advances every running motion by `seconds` in fixed steps, then draws. */
    advance(seconds: number) {
      const h = 1 / 240
      for (let t = 0; t < seconds - 1e-9; t += h) for (const m of [tl, orbit, opening]) if (m) m.time(Math.min(m.duration(), m.time() + h))
      draw()
    },
    /** Moves the drag by hand at a given time (ms), so a frozen clip can still throw. */
    dragAt(dx: number, time: number) { dragBy(dx, time) },
    /** Renders the no-WebGL stills: the stage in each state and every room tile, as WebP data URLs. */
    fallbacks() {
      if (!stage || !home) return {}
      tl?.progress(1)
      orbit?.progress(1)
      const out: Record<string, string> = {}
      const saved = savePose()
      const w = 904
      const h = 560
      const states: [string, Partial<HomeState>, number][] = [
        ['stage-lot', { walls: 'up', floor: 'upper', room: null }, CORNERS[0]],
        ['stage-upper', { walls: 'down', floor: 'upper', room: null }, CORNERS[1]],
        ['stage-ground', { walls: 'down', floor: 'ground', room: null }, CORNERS[1]],
        ['stage-main', { walls: 'down', floor: 'upper', room: 'main' }, CORNERS[1]],
        ['stage-living', { walls: 'down', floor: 'ground', room: 'living' }, CORNERS[1]],
      ]
      stage.layout({ w: Math.max(w, innerWidth), h: Math.max(h, innerHeight) })
      for (const [name, partial, yaw] of states) {
        const s = { ...state, ...partial }
        poseFor(s)
        Object.assign(home.pose.intro, { plinth: 1, drop: 0, squash: 0, props: 2 })
        home.apply()
        const rect = { x: 0, y: 0, w, h }
        const safe = safeArea(rect)
        const elevation = elevationFor(s)
        const f = framingFor(s, safe, yaw, elevation)
        home.focus.copy(f.focus)
        home.radius = f.radius
        const shot = shotFor(rect, { cx: 0.5, cy: (safe.top + safe.h / 2) / h, size: Math.min(safe.w, safe.h) / Math.min(w, h), yaw, elevation })
        out[name] = stage.print('home', shot, w, h, 'transparent').toDataURL('image/webp', 0.8)
      }
      root.querySelectorAll<HTMLCanvasElement>('canvas[data-print]').forEach(slot => {
        if (slot.width > 1) out[`tile-${slot.dataset.print}`] = slot.toDataURL('image/webp', 0.82)
      })
      restorePose(saved)
      layout()
      return out
    },
  }

  return {
    api,
    debug,
    update(next: HomeState) {
      state = { ...next, met: [...next.met] }
      showFallbacks()
      schedule()
    },
    dispose() {
      disposed = true
      tl?.kill()
      orbit?.kill()
      opening?.kill()
      cancelAnimationFrame(raf)
      root.removeEventListener('click', onClickCapture, true)
      root.removeEventListener('pointerdown', onDown)
      root.removeEventListener('pointermove', onMove)
      root.removeEventListener('pointerup', onUp)
      root.removeEventListener('pointercancel', onUp)
      root.removeEventListener('keydown', onKey)
      window.removeEventListener('resize', onResize)
      window.removeEventListener('scroll', schedule)
      stage?.dispose()
    },
  }
}

import gsap from 'gsap'
import { BURGER_SCALE, LAYERS, crownTop, gapOpen, indexOf, pose, type LayerId } from './build'
import { Channel, type ChannelApi } from './channel'
import { MODELS } from './assets'
import { BigMacScene, type Carton, type FocusEdge } from './scene'
import { LOOKS, type Look } from './look'

export type Hint = 'lid' | 'lift' | 'turn' | 'tap' | ''

/** Discrete hero state, emitted only when it changes. Continuous motion never touches React. */
export type HeroState = {
  phase: 'loading' | 'ready' | 'error'
  webgl: boolean
  lid: boolean
  apart: boolean
  view: 'hero' | 'detail'
  focus: LayerId | null
  hint: Hint
}

export type PressTarget = 'lid' | 'stack' | 'order' | 'see-inside' | 'close' | 'up' | 'down' | `layer-${LayerId}`

/** Every visitor action. The Studio demo drives the same calls, so a take reproduces real input. */
export type BigMacApi = {
  ready: Promise<void>
  lid: ChannelApi
  stack: ChannelApi
  orbit: { grab(): void; move(deg: number): void; release(degPerSec?: number): void; turnTo(deg: number): void; angle(): number }
  /** Opens the lid and separates the stack as needed, then focuses a layer. */
  inspect(id: LayerId): void
  focus(id: LayerId): void
  step(direction: 1 | -1): void
  close(): void
  /** Toggles the separated stack, opening the lid first if needed. */
  seeInside(): void
  order(): void
  /** Shows a tap at a control or layer, for takes recorded without a cursor. */
  press(target: PressTarget): void
  state(): HeroState
}

type Options = {
  onState(state: HeroState): void
  onOrder(): void
  /** A fixed device pixel ratio for recording; otherwise capped by pointer type. */
  pixelRatio?: number
  look?: Look
  carton?: Carton
  focusEdge?: FocusEdge
}

const TAP_MS = 250
const LOCK_PX = 6
const MAX_TURN = 900

export function createHero(root: HTMLElement, options: Options) {
  const el = <T extends Element = HTMLElement>(name: string) => root.querySelector(`[data-el="${name}"]`) as T
  const stage = el('stage')
  const canvas = el<HTMLCanvasElement>('canvas')
  const grip = el('grip')
  const finger = el('finger')
  const leader = el<SVGSVGElement>('leader')
  const leaderPath = leader.querySelector('path')!
  const leaderDot = leader.querySelector('circle')!
  const callout = el('callout')
  const labels = LAYERS.map(layer => root.querySelector<HTMLElement>(`[data-label="${layer.id}"]`)!)
  const query = new URLSearchParams(location.search)
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches || (import.meta.env.DEV && query.get('reduce') === '1')
  const ctx = gsap.context(() => {}, root)
  const run = <T>(fn: () => T): T => { let result!: T; ctx.add(() => { result = fn() }); return result }

  let state: HeroState = { phase: 'loading', webgl: true, lid: false, apart: false, view: 'hero', focus: null, hint: 'lid' }
  const emit = (patch: Partial<HeroState>) => {
    const next = { ...state, ...patch }
    if ((Object.keys(next) as (keyof HeroState)[]).every(key => next[key] === state[key])) return
    state = next
    root.dataset.view = state.view
    root.dataset.lid = state.lid ? 'open' : 'closed'
    root.dataset.phase = state.phase
    options.onState(state)
  }

  let scene: BigMacScene | null = null
  try {
    if (import.meta.env.DEV && query.get('webgl') === '0') throw new Error('WebGL disabled for testing')
    const asked = query.get('look') as Look | null
    const look = import.meta.env.DEV && asked && LOOKS.includes(asked) ? asked : options.look ?? 'ink'
    root.dataset.look = look
    const carton = import.meta.env.DEV && (query.get('carton') === 'red' || query.get('carton') === 'white') ? query.get('carton') as Carton : options.carton ?? 'red'
    const edgeAsked = query.get('edge')
    const focusEdge = import.meta.env.DEV && (edgeAsked === 'red' || edgeAsked === 'white') ? edgeAsked : options.focusEdge ?? 'white'
    scene = new BigMacScene(canvas, look, carton, focusEdge)
  } catch {
    emit({ webgl: false, phase: 'error' })
  }

  let dirty = true
  const wake = () => { dirty = true }
  const lid = new Channel({ open: { k: 140, c: 18 }, close: { k: 320, c: 30 }, tap: { k: 260, c: 32 }, flick: 1.5, over: [0.05, 0.3], under: [0.03, 0.2], reduced }, wake)
  // Restacking falls under gravity: about half a second from fully apart, landing with a squash.
  const stack = new Channel({ open: { k: 180, c: 22 }, close: { k: 300, c: 26 }, tap: { k: 260, c: 32 }, flick: 1.2, over: [0.06, 0.25], under: [0.05, 0.15], reduced, gravity: 8, land: { k: 900, c: 34 } }, wake)
  const orbit = new Channel({
    open: { k: 60, c: 15.5 }, close: { k: 60, c: 15.5 }, tap: { k: 120, c: 22 }, flick: 0, over: [0, 1], under: [0, 1], reduced, free: true,
    target: (angle, v) => Math.round((angle + Math.max(-MAX_TURN, Math.min(MAX_TURN, v)) * 0.3) / 90) * 90,
  }, wake)

  // Detail view: per-layer dimming and extra room, the camera's focus height, the leader line.
  const detail = { t: 0, y: 0.13, leader: 0, index: -1, from: -1, glide: 1 }
  /** How far each layer is focused (0 to 1): it grows and gains its white edge. */
  const focusAmount = LAYERS.map(() => 0)
  const room = LAYERS.map(() => 0)
  // Starts above the frame, so the first rendered frame never shows the carton before it drops in.
  const entrance = { drop: reduced ? 0 : 0.3, squash: 0 }
  // The order flight: progress along an arc to the bag, which is in world space under the header.
  const flight = { t: 0, x: 0, y: 0, z: 0 }
  let turned = false
  let detailTween: gsap.core.Timeline | null = null

  // Layout ---------------------------------------------------------------------------------
  let width = 1, height = 1
  function resize() {
    const box = stage.getBoundingClientRect()
    width = box.width
    height = box.height
    if (!scene) return
    const coarse = matchMedia('(pointer: coarse)').matches
    scene.phone = window.innerWidth < 1024
    scene.resize(width, height, options.pixelRatio ?? Math.min(devicePixelRatio, coarse ? 1.5 : 2))
    wake()
  }
  const observer = new ResizeObserver(resize)
  observer.observe(stage)
  resize()

  /** Recomputes every pose and the camera; returns the current layer poses. */
  function compose() {
    const poses = pose(stack.p, room)
    if (!scene) return poses
    scene.setLid(Math.max(-0.05, lid.p))
    scene.setDrop(entrance.drop, entrance.squash)
    if (flight.t > 0) {
      // A quadratic arc: up and over, then into the bag, shrinking and turning on the way.
      const t = flight.t, u = 1 - t
      const cx = flight.x * 0.35, cy = Math.max(flight.y, 0.1) + 0.06, cz = flight.z * 0.35
      const x = 2 * u * t * cx + t * t * flight.x
      const y = 2 * u * t * cy + t * t * flight.y
      const z = 2 * u * t * cz + t * t * flight.z
      // Shrinks early, so it is already small as it crosses under the header to the bag.
      scene.setFlight(x, y, z, 1 - 0.82 * (1 - u * u), 0.9 * t)
    } else scene.setFlight(0, 0, 0, 1, 0)
    scene.setPose(poses, orbit.p, focusAmount)
    const focusY = detail.y * BURGER_SCALE
    scene.aim(scene.frame(Math.min(1, Math.max(0, lid.p)), Math.min(1, Math.max(0, stack.p)), detail.t, focusY), (poses[0].y) * BURGER_SCALE)
    return poses
  }

  function place(node: HTMLElement | SVGElement, x: number, y: number) {
    node.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`
  }

  /** Labels, leader, callout and the grip box follow the projected layers every frame. */
  function overlay() {
    if (!scene) return
    const phone = scene.phone
    const anchors = LAYERS.map((_, i) => scene!.anchor(i))
    const column = phone ? width - 8 : 0
    LAYERS.forEach((_, i) => {
      const show = i === 0 ? gapOpen(0, stack.p) : gapOpen(i - 1, stack.p)
      const visible = Math.max(0, Math.min(1, (show - 0.35) / 0.4)) * (state.phase === 'ready' ? 1 : 0)
      const label = labels[i]
      const a = anchors[i]
      // In the detail view the callout replaces the labels, so nothing competes with it.
      const shown = visible * (1 - detail.t)
      label.style.opacity = shown.toFixed(3)
      label.style.pointerEvents = shown > 0.5 ? 'auto' : 'none'
      label.tabIndex = shown > 0.5 ? 0 : -1
      // Labels sit right of the rim, but never past the stage edge.
      const x = phone ? Math.max(a.x + 14, column - label.offsetWidth) : Math.min(a.x + 32, width - label.offsetWidth - 8)
      place(label, x, a.y)
      label.style.setProperty('--reach', `${Math.max(0, x - a.x - 4).toFixed(1)}px`)
    })

    // The detail callout sits beside its layer on desktop, docked below the stage on a phone.
    if (detail.index >= 0) {
      // Switching layers glides the card and its leader from the old layer to the new one.
      const to = anchors[detail.index]
      const from = detail.from >= 0 ? anchors[detail.from] : to
      const g = detail.glide
      const a = { x: from.x + (to.x - from.x) * g, y: from.y + (to.y - from.y) * g }
      const box = callout.getBoundingClientRect()
      // Beside the layer's rim when there is room, otherwise held inside the stage's right edge.
      const cx = phone ? 12 : Math.max(16, Math.min(width - box.width - 16, a.x + 48))
      const cy = phone ? height - box.height - 10 : Math.max(12, Math.min(height - box.height - 12, a.y - 40))
      place(callout, cx, cy)
      callout.style.opacity = Math.min(1, detail.t * 1.6).toFixed(3)
      callout.style.pointerEvents = detail.t > 0.5 ? 'auto' : 'none'
      // The leader leaves the card's edge nearest the layer and ends in a dot on its rim.
      const startX = phone ? Math.min(width - 24, a.x + 30) : cx
      const startY = phone ? cy : Math.max(cy + 20, Math.min(cy + box.height - 20, a.y))
      const d = phone ? `M${startX},${startY} L${startX},${a.y + 8} L${a.x},${a.y}` : `M${startX},${startY} L${a.x},${a.y}`
      leaderPath.setAttribute('d', d)
      const length = leaderPath.getTotalLength()
      leaderPath.style.strokeDasharray = `${length}`
      leaderPath.style.strokeDashoffset = `${length * (1 - detail.leader)}`
      leaderDot.setAttribute('cx', a.x.toFixed(1))
      leaderDot.setAttribute('cy', a.y.toFixed(1))
      leaderDot.style.opacity = detail.leader > 0.95 ? '1' : '0'
      leaderPath.style.opacity = detail.leader > 0.001 ? '1' : '0'
    } else {
      callout.style.opacity = '0'
      callout.style.pointerEvents = 'none'
      leaderPath.style.opacity = '0'
      leaderDot.style.opacity = '0'
    }

    // The grip covers the carton and the burger only, so the rest of the page still scrolls.
    const top = scene.project(0, crownTop(Math.max(0, stack.p)) + 0.012)
    const bottom = scene.project(0, -0.01)
    const r = scene.scale() * 0.075 / BURGER_SCALE
    const centre = scene.project(0, 0.05)
    grip.style.left = `${(centre.x - r).toFixed(1)}px`
    grip.style.width = `${(r * 2).toFixed(1)}px`
    grip.style.top = `${Math.min(top.y, scene.project(0, 0.095).y).toFixed(1)}px`
    grip.style.height = `${Math.max(40, bottom.y - Math.min(top.y, scene.project(0, 0.095).y)).toFixed(1)}px`
  }

  // While an order boxes the burger, and afterwards, no hint prompts; opening the lid again brings them back.
  let ordering = false
  let ordered = false
  function hint(): Hint {
    if (state.view === 'detail' || ordering) return ''
    if (ordered && lid.target < 0.5) return ''
    if (lid.target > 0.5) ordered = false
    if (lid.target < 0.5) return 'lid'
    if (stack.target < 0.5) return 'lift'
    if (!turned) return 'turn'
    return 'tap'
  }

  function sync() {
    emit({
      lid: lid.target > 0.5,
      apart: stack.target > 0.5,
      hint: state.phase === 'ready' ? hint() : state.hint,
    })
    const value = Math.round(Math.min(1, Math.max(0, stack.p)) * 100)
    grip.setAttribute('aria-valuenow', String(value))
    grip.setAttribute('aria-valuetext', lid.target < 0.5 ? 'Box closed' : value < 2 ? 'Stacked' : value > 98 ? 'All nine layers apart' : 'Separating')
  }

  // One loop: springs on a fixed step, rendering only when something changed.
  function tick(_time: number, deltaMs: number) {
    const moving = [lid.step(deltaMs), stack.step(deltaMs), orbit.step(deltaMs)].some(Boolean)
    if (!moving && !dirty) return
    dirty = false
    compose()
    overlay()
    scene?.render()
    sync()
  }
  gsap.ticker.add(tick)

  // Gestures ---------------------------------------------------------------------------------
  type Drag = { id: number; x: number; y: number; t: number; axis: '' | 'x' | 'y'; from: number; resting: boolean; layer: number; table?: { p: number; y: number }[]; crownY: number; lidPx: number; turnPx: number }
  let drag: Drag | null = null

  const busy = () => lid.active || stack.active || orbit.active || !!detailTween?.isActive()

  /** Screen height of the crown top across explode progress, for a 1:1 lift while the camera moves. */
  function crownTable() {
    if (!scene) return []
    const table: { p: number; y: number }[] = []
    for (let i = 0; i <= 64; i++) {
      const p = i / 64
      const poses = pose(p)
      scene.aim(scene.frame(1, p, 0, 0), poses[0].y * BURGER_SCALE)
      table.push({ p, y: scene.project(0, poses[0].y + LAYERS[0].height).y })
    }
    compose()
    return table
  }

  function invert(table: { p: number; y: number }[], y: number) {
    const first = table[0], last = table[table.length - 1]
    if (y >= first.y) return first.p + (y - first.y) / ((table[1].y - first.y) / (table[1].p - first.p))
    if (y <= last.y) {
      const prev = table[table.length - 2]
      return last.p + (y - last.y) / ((last.y - prev.y) / (last.p - prev.p))
    }
    for (let i = 1; i < table.length; i++) {
      const a = table[i - 1], b = table[i]
      if ((y <= a.y && y >= b.y) || (y >= a.y && y <= b.y)) return a.p + (b.p - a.p) * ((y - a.y) / (b.y - a.y || 1))
    }
    return stack.p
  }

  function local(event: PointerEvent) {
    const box = stage.getBoundingClientRect()
    return { x: event.clientX - box.left, y: event.clientY - box.top }
  }

  function onDown(event: PointerEvent) {
    if (drag || event.button > 0 || !scene || state.phase !== 'ready') return
    event.preventDefault()
    const point = local(event)
    const resting = !busy()
    // Touching the burger cancels an order in progress, so hints come back.
    ordering = false
    // Touching a moving stack catches it where it is.
    for (const channel of [lid, stack, orbit]) if (channel.active) channel.grab()
    drag = {
      id: event.pointerId, x: event.clientX, y: event.clientY, t: performance.now(), axis: '', from: 0, resting,
      layer: scene.pick(point.x, point.y), crownY: 0,
      lidPx: Math.max(60, scene.scale() * 0.09),
      turnPx: Math.max(30, scene.scale() * LAYERS[0].radius),
    }
    try { grip.setPointerCapture(event.pointerId) } catch { /* synthetic or already released pointers */ }
  }

  function onMove(event: PointerEvent) {
    if (!drag || event.pointerId !== drag.id || !scene) return
    const dx = event.clientX - drag.x, dy = event.clientY - drag.y
    if (!drag.axis) {
      if (Math.hypot(dx, dy) < LOCK_PX) return
      drag.axis = Math.abs(dy) >= 1.15 * Math.abs(dx) ? 'y' : 'x'
      if (drag.axis === 'y') {
        if (lid.p < 0.95) { drag.from = lid.p; lid.grab(); release(stack, orbit) }
        else {
          if (state.view === 'detail') close(true)
          drag.from = stack.p
          drag.table = crownTable()
          drag.crownY = drag.table.length ? drag.table[0].y + 0 : 0
          drag.crownY = drag.table.length ? interpolate(drag.table, stack.p) : 0
          stack.grab()
          release(lid, orbit)
        }
      } else {
        if (lid.p < 0.95) { drag.axis = ''; drag.x = event.clientX; drag.y = event.clientY; return }
        drag.from = orbit.p
        orbit.grab()
        turned = true
        release(lid, stack)
      }
      root.dataset.touched = 'true'
    }
    if (drag.axis === 'y' && lid.mode === 'drag') lid.move(drag.from - dy / (drag.lidPx * 0.8))
    else if (drag.axis === 'y' && drag.table?.length) stack.move(invert(drag.table, drag.crownY + dy))
    else if (drag.axis === 'x') orbit.move(drag.from + dx / drag.turnPx * 180 / Math.PI)
  }

  function interpolate(table: { p: number; y: number }[], p: number) {
    const clamped = Math.min(1, Math.max(0, p))
    const i = Math.min(table.length - 2, Math.floor(clamped * (table.length - 1)))
    const a = table[i], b = table[i + 1]
    return a.y + (b.y - a.y) * ((clamped - a.p) / (b.p - a.p))
  }

  function release(...channels: Channel[]) {
    for (const channel of channels) if (channel.mode === 'drag') channel.release(0)
  }

  function onUp(event: PointerEvent) {
    if (!drag || event.pointerId !== drag.id) return
    const current = drag
    drag = null
    const tap = !current.axis && current.resting && performance.now() - current.t < TAP_MS && event.type === 'pointerup'
    if (!current.axis) {
      release(lid, stack, orbit)
      if (tap) tapAt(current.layer)
      return
    }
    if (lid.mode === 'drag') lid.release()
    if (stack.mode === 'drag') stack.release()
    if (orbit.mode === 'drag') {
      const v = orbit.measured()
      orbit.release(Math.max(-MAX_TURN, Math.min(MAX_TURN, v)))
    }
  }

  function tapAt(layer: number) {
    root.dataset.touched = 'true'
    if (lid.target < 0.5) { lid.go(1); return }
    if (state.view === 'detail') { if (layer >= 0) focus(LAYERS[layer].id); else close(); return }
    if (stack.target < 0.5) { stack.go(1); return }
    if (layer >= 0) inspect(LAYERS[layer].id)
  }

  grip.addEventListener('pointerdown', onDown)
  grip.addEventListener('pointermove', onMove)
  grip.addEventListener('pointerup', onUp)
  grip.addEventListener('pointercancel', onUp)

  function onKey(event: KeyboardEvent) {
    const key = event.key
    if (key === 'ArrowUp' || key === 'ArrowDown') {
      if (lid.target < 0.5) lid.go(1)
      else stack.go(Math.min(1, Math.max(0, Math.round((stack.target + (key === 'ArrowUp' ? 0.1 : -0.1)) * 10) / 10)))
    } else if (key === 'Home') stack.go(0)
    else if (key === 'End') { if (lid.target < 0.5) lid.go(1); stack.go(1) }
    else if (key === 'ArrowLeft' || key === 'ArrowRight') { turned = true; orbit.go(Math.round(orbit.target / 90) * 90 + (key === 'ArrowRight' ? 90 : -90)) }
    else if (key === 'Enter' || key === ' ') seeInside()
    else return
    root.dataset.touched = 'true'
    event.preventDefault()
  }
  grip.addEventListener('keydown', onKey)

  function onEscape(event: KeyboardEvent) {
    if (event.key === 'Escape' && state.view === 'detail') close()
  }
  window.addEventListener('keydown', onEscape)

  // Detail view -------------------------------------------------------------------------------
  /** Only the focused layer changes: it grows and gains an edge; every layer keeps its colour. */
  function focusTargets(index: number) {
    return LAYERS.map((_, i) => i === index ? 1 : 0)
  }

  function focusTo(index: number) {
    const fresh = detail.index < 0 || detail.t < 0.5
    detailTween?.kill()
    const poses = pose(1)
    const centre = poses[index].y + LAYERS[index].height / 2
    // From the layer the card is on now (mid-glide counts as the nearer end), to the new one.
    detail.from = fresh ? -1 : detail.glide < 0.5 && detail.from >= 0 ? detail.from : detail.index
    detail.glide = fresh ? 1 : 0
    detail.index = index
    emit({ view: 'detail', focus: LAYERS[index].id, hint: '' })
    const duration = reduced ? 0.15 : fresh ? 0.8 : 0.55
    const targets = focusTargets(index)
    detailTween = run(() => {
      const tl = gsap.timeline({ onUpdate: wake })
      tl.to(detail, { t: 1, y: centre, duration, ease: 'power3.inOut' }, 0)
      tl.to(focusAmount, { ...Object.fromEntries(targets.map((v, i) => [i, v])), duration: reduced ? 0.15 : duration, ease: 'power2.inOut' }, 0)
      tl.to(room, { ...Object.fromEntries(LAYERS.map((_, i) => [i, i === index ? 1 : 0])), duration, ease: 'power3.inOut' }, 0)
      if (fresh) tl.fromTo(detail, { leader: 0 }, { leader: 1, duration: reduced ? 0.01 : 0.35, ease: 'power2.out' }, reduced ? 0 : duration * 0.45)
      else {
        detail.leader = 1
        tl.to(detail, { glide: 1, duration, ease: 'power2.inOut' }, 0)
      }
      return tl
    })
  }

  function inspect(id: LayerId) {
    const index = indexOf(id)
    if (lid.target < 0.5 || lid.p < 0.95) {
      lid.go(1)
      lid.after = () => inspect(id)
      return
    }
    if (stack.p < 0.98) {
      stack.go(1)
      stack.after = () => focusTo(index)
      return
    }
    focusTo(index)
  }

  function close(immediate = false) {
    if (detail.index < 0 && detail.t === 0) return
    detailTween?.kill()
    emit({ view: 'hero', focus: null })
    if (immediate) {
      detail.t = 0; detail.leader = 0; detail.index = -1; detail.from = -1; detail.glide = 1
      focusAmount.fill(0); room.fill(0)
      wake()
      sync()
      return
    }
    detailTween = run(() => gsap.timeline({ onUpdate: wake, onComplete: () => { detail.index = -1; detail.from = -1; detail.glide = 1; wake(); sync() } })
      .to(detail, { leader: 0, duration: 0.12, ease: 'power1.in' }, 0)
      .to(detail, { t: 0, duration: reduced ? 0.15 : 0.45, ease: 'power2.out' }, 0)
      .to(focusAmount, { ...Object.fromEntries(LAYERS.map((_, i) => [i, 0])), duration: reduced ? 0.15 : 0.45, ease: 'power2.out' }, 0)
      .to(room, { ...Object.fromEntries(LAYERS.map((_, i) => [i, 0])), duration: reduced ? 0.15 : 0.45, ease: 'power2.out' }, 0))
  }

  function focus(id: LayerId) {
    if (state.view !== 'detail') return inspect(id)
    focusTo(indexOf(id))
  }

  function step(direction: 1 | -1) {
    const index = detail.index < 0 ? indexOf('club') : detail.index
    focus(LAYERS[(index - direction + LAYERS.length) % LAYERS.length].id)
  }

  function seeInside() {
    root.dataset.touched = 'true'
    if (state.view === 'detail') { close(); return }
    if (lid.target < 0.5) {
      lid.go(1)
      lid.after = () => stack.go(1)
      return
    }
    stack.toggle()
  }

  /** Boxes the burger, then adds it to the bag: the detail view eases out while the stack restacks. */
  function order() {
    if (state.view === 'detail') close()
    ordering = true
    const done = () => flyAway()
    const shut = () => {
      if (lid.p > 0.02 || lid.target > 0.02) { lid.go(0); lid.after = done } else done()
    }
    if (stack.p > 0.02 || stack.target > 0.02) { stack.go(0); stack.after = shut } else shut()
  }

  // Shown takes: a finger dot for API-driven drags, a ripple for presses.
  function showFinger(on: boolean, x = 0, y = 0) {
    finger.dataset.on = on ? 'true' : 'false'
    if (on) place(finger, x, y)
  }

  function press(target: PressTarget) {
    let x = 0, y = 0
    const stageBox = stage.getBoundingClientRect()
    if (target.startsWith('layer-') && scene) {
      const index = indexOf(target.slice(6) as LayerId)
      const poses = pose(stack.p, room)
      const p = scene.project(0, poses[index].y + LAYERS[index].height / 2)
      x = p.x; y = p.y
    } else if ((target === 'lid' || target === 'stack') && scene) {
      const p = target === 'lid' ? scene.project(0, 0.088 / BURGER_SCALE, 0.06 / BURGER_SCALE) : scene.project(0, crownTop(stack.p))
      x = p.x; y = p.y
    } else {
      const node = root.querySelector<HTMLElement>(`[data-press="${target}"]`)
      if (!node) return
      const box = node.getBoundingClientRect()
      x = box.left + box.width / 2 - stageBox.left
      y = box.top + box.height / 2 - stageBox.top
    }
    // Fixed to the viewport, so a tap on a button outside the stage is not clipped by it.
    const ripple = document.createElement('span')
    ripple.className = 'bm-ripple'
    ripple.style.position = 'fixed'
    place(ripple, stageBox.left + x, stageBox.top + y)
    root.append(ripple)
    ripple.addEventListener('animationend', () => ripple.remove())
  }

  /** Wraps a channel so API-driven drags show the finger following its grip point. */
  function shown(channel: Channel, grip: () => { x: number; y: number }): ChannelApi {
    return {
      grab() { channel.grab(); const g = grip(); showFinger(true, g.x, g.y); root.dataset.touched = 'true' },
      move(p) { channel.move(p); const g = grip(); showFinger(true, g.x, g.y) },
      release(v) { channel.release(v); window.setTimeout(() => showFinger(false), 150) },
      open: () => channel.open(), close: () => channel.close(), toggle: () => channel.toggle(),
      set: p => channel.set(p), progress: () => channel.progress(),
    }
  }
  const lidGrip = () => scene ? scene.project(0, (0.088 + 0.05 * Math.sin(Math.min(1, lid.p) * 1.6)) / BURGER_SCALE, (0.065 - 0.06 * Math.min(1, lid.p)) / BURGER_SCALE) : { x: 0, y: 0 }
  const crownGrip = () => scene ? scene.project(0, crownTop(stack.p) - 0.006, 0.02) : { x: 0, y: 0 }
  const rimGrip = () => scene ? scene.project(0, pose(stack.p)[0].y + 0.012, LAYERS[0].radius) : { x: 0, y: 0 }

  // Loading ------------------------------------------------------------------------------------
  /** The boxed burger flies into the bag; the bag ticks up and a fresh carton drops into its place. */
  function flyAway() {
    const finish = () => { ordering = false; ordered = true; options.onOrder(); sync() }
    if (reduced || !scene) { finish(); return }
    const bag = root.querySelector('.bm-bag')!.getBoundingClientRect()
    const box = stage.getBoundingClientRect()
    const target = scene.worldAt(bag.left + bag.width / 2 - box.left, bag.top + bag.height / 2 - box.top)
    Object.assign(flight, { t: 0, x: target.x, y: target.y - 0.03, z: target.z })
    // The flight ends and the next carton is lifted above the frame in the same instant, so the
    // original spot stays empty until the fresh carton lands (no flash of a box between them).
    run(() => gsap.timeline({ onUpdate: wake })
      .to(flight, { t: 1, duration: 0.7, ease: 'power2.in' })
      .call(() => {
        flight.t = 0
        entrance.drop = 0.3
        entrance.squash = 0
        finish()
      })
      .add(dropIn(), '+=0.2'))
  }

  /** A carton falls from above the frame onto its spot; \`entrance.drop\` must already hold it up there. */
  function dropIn() {
    return gsap.timeline({ onUpdate: wake })
      .to(entrance, { drop: 0, duration: 0.55, ease: 'power2.in', immediateRender: false })
      .to(entrance, { squash: 0.03, duration: 0.08, ease: 'power1.out' })
      .to(entrance, { squash: 0, duration: 0.36, ease: 'back.out(3)' })
  }

  /** The page opens the same way an order ends: the carton drops in. */
  function entranceIn() {
    if (reduced) return
    run(() => dropIn())
  }

  let destroyed = false
  const fonts = Promise.all([
    document.fonts.load('900 100px "Archivo Variable"', 'Big Mac'),
    document.fonts.load('500 16px "Archivo Variable"', 'Nine layers'),
  ]).catch(() => undefined)
  const ready: Promise<void> = (async () => {
    if (!scene) throw new Error('WebGL unavailable')
    await Promise.all([fonts, scene.load(MODELS)])
    if (destroyed) return
    compose()
    await scene.warm()
    if (destroyed) return
    resize()
    compose()
    scene.render()
    performance.mark('bigmac:ready')
    emit({ phase: 'ready' })
    sync()
    entranceIn()
    wake()
  })()
  ready.catch(() => { if (!destroyed) emit({ phase: 'error', webgl: false }) })

  const api: BigMacApi = {
    ready: ready.catch(() => undefined),
    lid: shown(lid, lidGrip),
    stack: shown(stack, crownGrip),
    orbit: {
      grab() { orbit.grab(); turned = true; const g = rimGrip(); showFinger(true, g.x, g.y) },
      move(deg) { orbit.move(deg); const g = rimGrip(); showFinger(true, g.x, g.y) },
      release(v) { orbit.release(v); window.setTimeout(() => showFinger(false), 150) },
      turnTo(deg) { turned = true; orbit.go(deg) },
      angle: () => orbit.p,
    },
    inspect, focus, step, close: () => close(), seeInside, order, press,
    state: () => state,
  }
  if (import.meta.env.DEV) (window as unknown as { __bigMacApi?: BigMacApi }).__bigMacApi = api

  return {
    api,
    destroy() {
      destroyed = true
      gsap.ticker.remove(tick)
      ctx.revert()
      observer.disconnect()
      window.removeEventListener('keydown', onEscape)
      grip.removeEventListener('pointerdown', onDown)
      grip.removeEventListener('pointermove', onMove)
      grip.removeEventListener('pointerup', onUp)
      grip.removeEventListener('pointercancel', onUp)
      grip.removeEventListener('keydown', onKey)
      scene?.dispose()
    },
  }
}

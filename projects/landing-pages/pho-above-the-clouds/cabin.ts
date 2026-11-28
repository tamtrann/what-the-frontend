import gsap from 'gsap'
import { ART } from './assets'
import type { Content } from './content'
import { DESKTOP_FRAMING, PHONE_FRAMING, planeAt, type Framing } from './framing'
import { BOWL, PARALLAX, PINS, type Pt } from './layout'
import { createStage, type Stage } from './stage'

export type View = 'closed' | 'spread' | 'detail'

export type CabinState = {
  phase: 'loading' | 'ready'
  view: View
  /** The cover has started to open (the page underneath becomes the page). */
  opening: boolean
  /** The ingredient the loupe is on. */
  focus: number
  /** The shade has been raised at least once; the hint goes away. */
  raised: boolean
}

export type PressTarget = 'open' | 'inspect' | 'back' | 'shade' | `row-${number}` | `pin-${number}`

export type CabinApi = {
  /** Resolves once fonts and layers are in. */
  ready: Promise<void>
  open(): void
  /** Sets the shade directly, as a drag does (0 = down, 1 = up). */
  setShade(value: number): void
  raiseShade(to?: number, duration?: number): void
  /** A finger on the shade's lip, for the recorded take. `null` lifts it. */
  holdShade(value: number | null): void
  inspect(index?: number): void
  focusIngredient(index: number): void
  next(step?: 1 | -1): void
  close(): void
  press(target: PressTarget): void
  state(): CabinState
}

export const initialState = (): CabinState =>
  ({ phase: 'loading', view: 'closed', opening: false, focus: 0, raised: false })

const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches
const PHONE = window.matchMedia('(max-width: 760px)')
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const smooth = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t) }
const MAGNIFY = 2.4

/**
 * Runs the page. One owner per animated value: `cover.a` (the menu cover's angle, 0–180),
 * `lens.f` (focus from the card to the bowl), `shade.v` (the window shade), `cam.d` (the dolly into the
 * bowl) and `loupe`. The stage and the DOM are painted from them on every tick.
 */
export function createCabin(root: HTMLElement, content: Content, onState: (s: CabinState) => void) {
  const q = <T extends Element = HTMLElement>(sel: string) => root.querySelector<T>(sel)!
  const host = q('[data-el="stage"]')
  const canvas = q<HTMLCanvasElement>('[data-el="canvas"]')
  const leaf = q('[data-el="leaf"]')
  const front = q('[data-el="front"]')
  const shadeHit = q('[data-el="shade-hit"]')
  const hint = q('[data-el="hint"]')
  const loupeEl = q('[data-el="loupe"]')
  const leader = q<SVGLineElement>('[data-el="leader"]')
  const touch = q('[data-el="touch"]')
  const pinEls = () => [...root.querySelectorAll<HTMLElement>('[data-pin]')]
  const ids = content.ingredients.map(i => i.id)

  const ctx = gsap.context(() => {}, root)
  let state = initialState()
  let destroyed = false
  const set = (patch: Partial<CabinState>) => {
    state = { ...state, ...patch }
    root.dataset.view = state.view
    if (!destroyed) onState(state)
  }
  const tween = (target: object, vars: gsap.TweenVars) => {
    if (reduced()) { gsap.set(target, { ...vars, duration: 0, delay: 0 }); vars.onComplete?.call(null); return }
    ctx.add(() => gsap.to(target, vars))
  }

  const cover = { a: 0 }
  const lens = { f: 0 }
  const shade = { v: 0 }
  const cam = { d: 0 }
  const loupe = { x: PINS.broth.x, y: PINS.broth.y, cx: 0, cy: 0, open: 0 }
  let stage: Stage | null = null
  let framing: Framing = DESKTOP_FRAMING
  let W = 0, H = 0
  let clock0 = gsap.ticker.time

  const sunOf = (v: number) => smooth(0.04, 0.95, v)
  const plane = (k: number, d = cam.d) => planeAt(W, H, framing, k, d)
  const toScreen = (p: Pt, k = PARALLAX.tray, d = cam.d) => { const s = plane(k, d); return { x: s.x + p.x * s.s, y: s.y + p.y * s.s } }

  // ---- Layout -------------------------------------------------------------------------------
  function layout() {
    framing = PHONE.matches ? PHONE_FRAMING : DESKTOP_FRAMING
    W = host.clientWidth; H = host.clientHeight
    const hostBox = host.getBoundingClientRect(), leafBox = leafRect()
    const rim = plane(PARALLAX.tray, 0).s * 750
    const r = PHONE.matches ? Math.min(92, rim * 0.74) : Math.min(leafBox.w * 0.33, leafBox.h * 0.33, rim * 0.48)
    // The leaf in stage coordinates, inset so the die-cut and its rim stay whole.
    const m = 14
    const lx0 = leafBox.x - hostBox.left + r + m, lx1 = leafBox.x - hostBox.left + leafBox.w - r - m
    const ly0 = leafBox.y - hostBox.top + r + m, ly1 = leafBox.y - hostBox.top + leafBox.h - r - m
    // The photo is cover-fitted, so at most aspects one axis overflows. Pan it along that axis until the
    // bowl sits inside the leaf, without ever showing the photo's edge.
    if (!PHONE.matches) {
      const at = toScreen(BOWL, PARALLAX.tray, 0), s0 = plane(PARALLAX.tray, 0).s0
      const want = { x: clamp(at.x, lx0, Math.max(lx0, lx1)), y: clamp(at.y, ly0, Math.max(ly0, ly1)) }
      const src = ART.source, rg = framing.region
      const cx = clamp(rg.x + rg.w / 2 + (at.x - want.x) / s0, W / (2 * s0), src.w - W / (2 * s0))
      const cy = clamp(rg.y + rg.h / 2 + (at.y - want.y) / s0, H / (2 * s0), src.h - H / (2 * s0))
      framing = { ...framing, region: { ...rg, x: cx - rg.w / 2, y: cy - rg.h / 2 } }
    }
    if (stage) { stage.configure(framing); stage.resize() }
    // The die-cut sits on the bowl, wherever the bowl is on screen; if the photo cannot pan far enough,
    // it stays whole on the card rather than running off its edge.
    const bowl = toScreen(BOWL, PARALLAX.tray, 0)
    const hx = PHONE.matches ? bowl.x : clamp(bowl.x, lx0, Math.max(lx0, lx1))
    const hy = PHONE.matches ? bowl.y : clamp(bowl.y, ly0, Math.max(ly0, ly1))
    front.style.setProperty('--hx', `${hostBox.left + hx - leafBox.x}px`)
    front.style.setProperty('--hy', `${hostBox.top + hy - leafBox.y}px`)
    front.style.setProperty('--hr', `${r}px`)
    paint()
  }
  /** The leaf's rest box (closed), ignoring its rotation. */
  function leafRect() {
    const parent = leaf.offsetParent as HTMLElement | null
    const p = parent?.getBoundingClientRect() ?? { left: 0, top: 0 }
    return { x: p.left + leaf.offsetLeft, y: p.top + leaf.offsetTop, w: leaf.offsetWidth, h: leaf.offsetHeight }
  }

  // ---- Paint --------------------------------------------------------------------------------
  function paint() {
    const time = gsap.ticker.time - clock0
    const v = clamp(shade.v, 0, 1), sun = sunOf(v)
    stage?.render({ focus: lens.f, shade: v, sun, dolly: cam.d, time })
    root.style.setProperty('--sun', sun.toFixed(3))

    // The cover: angle-driven transform and shading.
    const a = cover.a
    leaf.style.transform = PHONE.matches ? `rotateX(${-a}deg)` : `rotateY(${-a}deg)`
    const rad = (a * Math.PI) / 180
    root.style.setProperty('--turn', Math.sin(rad).toFixed(3))
    root.style.setProperty('--glint', Math.max(0, 1 - Math.abs(a - 96) / 26).toFixed(3))
    root.style.setProperty('--open', (a / 180).toFixed(3))

    // The shade's hit area follows the window; the hint sits on the shade's lip.
    const ap = ART.aperture
    const tl = toScreen({ x: ap.x0, y: ap.y0 }, PARALLAX.cabin), br = toScreen({ x: ap.x1, y: ap.y1 }, PARALLAX.cabin)
    Object.assign(shadeHit.style, { left: `${tl.x}px`, top: `${tl.y}px`, width: `${br.x - tl.x}px`, height: `${br.y - tl.y}px` })
    shadeHit.setAttribute('aria-valuenow', String(Math.round(v * 100)))
    const lipY = br.y - v * (br.y - tl.y) - 8
    hint.style.transform = `translate(${(tl.x + br.x) / 2}px, ${Math.max(tl.y + 30, lipY)}px)`

    // Pins and loupe live on the tray plane.
    pinEls().forEach((el, i) => {
      const p = toScreen(PINS[ids[i]])
      el.style.transform = `translate(${p.x}px, ${p.y}px)`
    })
    paintLoupe()
  }

  // ---- Loupe --------------------------------------------------------------------------------
  const loupeR = () => (PHONE.matches ? 54 : Math.min(118, W * 0.075))
  /** Outward from the bowl first, then turning in 45° steps; the spot must stay clear of the page. */
  function spotFor(pin: Pt): Pt {
    const P = toScreen(pin), C = toScreen(BOWL), R = loupeR()
    let dx = P.x - C.x, dy = P.y - C.y
    const len = Math.hypot(dx, dy)
    if (len < 10) { dx = 0.6; dy = -0.8 } else { dx /= len; dy /= len }
    const gap = R + 30
    const pageRight = PHONE.matches ? 0 : leafRect().x - host.getBoundingClientRect().left
    // Leave room for the label under the loupe.
    const left = pageRight + R + 16, top = R + (PHONE.matches ? 34 : 90), bottom = H - R - (PHONE.matches ? 34 : 78)
    const fits = (c: Pt) => c.x >= left && c.x <= W - R - 16 && c.y >= top && c.y <= bottom
    const options = [0, -45, 45, -90, 90, 135, -135, 180].map(deg => {
      const a = (deg * Math.PI) / 180
      return { x: P.x + (dx * Math.cos(a) - dy * Math.sin(a)) * gap, y: P.y + (dx * Math.sin(a) + dy * Math.cos(a)) * gap }
    })
    const pick = options.find(fits) ?? options[0]
    return { x: clamp(pick.x, left, W - R - 16), y: clamp(pick.y, top, bottom) }
  }
  function paintLoupe() {
    const R = loupeR(), box = ART.closeupBox
    const s = plane(PARALLAX.tray).s * MAGNIFY
    const P = toScreen({ x: loupe.x, y: loupe.y })
    const open = loupe.open
    loupeEl.style.width = loupeEl.style.height = `${2 * R}px`
    loupeEl.style.left = `${loupe.cx - R}px`
    loupeEl.style.top = `${loupe.cy - R}px`
    loupeEl.style.backgroundSize = `${box.w * s}px ${box.h * s}px`
    loupeEl.style.backgroundPosition = `${R - (loupe.x - box.x) * s}px ${R - (loupe.y - box.y) * s}px`
    loupeEl.style.transform = `scale(${0.4 + 0.6 * open})`
    loupeEl.style.opacity = String(Math.min(1, open * 1.6))
    loupeEl.style.setProperty('--ly', `${loupe.cy < P.y ? -1 : 1}`)
    const nx = loupe.cx - P.x, ny = loupe.cy - P.y, nl = Math.hypot(nx, ny) || 1
    const rim = R * (0.4 + 0.6 * open)
    leader.setAttribute('x1', String(P.x)); leader.setAttribute('y1', String(P.y))
    leader.setAttribute('x2', String(loupe.cx - (nx / nl) * rim)); leader.setAttribute('y2', String(loupe.cy - (ny / nl) * rim))
    leader.style.opacity = String(open)
  }
  /** Aim at an ingredient. The spot is chosen for the detail framing, so it does not chase the dolly. */
  function aimLoupe(index: number, glide: boolean) {
    const pin = PINS[ids[index]]
    if (!pin) return
    const d = cam.d
    cam.d = 1
    const spot = spotFor(pin)
    cam.d = d
    gsap.killTweensOf(loupe, 'x,y,cx,cy')
    if (!glide) { Object.assign(loupe, { x: pin.x, y: pin.y, cx: spot.x, cy: spot.y }); return }
    tween(loupe, { x: pin.x, y: pin.y, cx: spot.x, cy: spot.y, duration: 0.5, ease: 'power3.inOut' })
  }

  // ---- Cover --------------------------------------------------------------------------------
  function open() {
    if (state.view !== 'closed' || state.opening) return
    set({ opening: true })
    gsap.killTweensOf([cover, lens])
    const rest = 1 - cover.a / 180
    if (reduced()) {
      cover.a = 180; lens.f = 1
      set({ view: 'spread' })
      return
    }
    ctx.add(() => {
      gsap.timeline({ onComplete: () => set({ view: 'spread' }) })
        .to(cover, { a: 180, duration: 0.45 + 0.65 * rest, ease: rest > 0.9 ? 'power2.inOut' : 'power2.out' }, 0)
        // The focus pulls from the card to the bowl as the cover clears the lens.
        .to(lens, { f: 1, duration: 0.85 * Math.max(0.5, rest), ease: 'power2.inOut' }, 0.35 * rest)
        // A small settle as the cover lands on the page.
        .to(cover, { a: 178.5, duration: 0.09, ease: 'power1.out' }, '>-0.02')
        .to(cover, { a: 180, duration: 0.16, ease: 'power1.inOut' })
    })
  }
  function closeCover() {
    gsap.killTweensOf([cover, lens])
    set({ opening: false })
    tween(cover, { a: 0, duration: 0.35, ease: 'power2.out' })
    tween(lens, { f: 0, duration: 0.35, ease: 'power2.out' })
  }

  // Dragging the cover by its free edge.
  let coverDrag: { x: number; y: number; a: number; t: number; moved: boolean; id: number } | null = null
  function onCoverDown(e: PointerEvent) {
    if (state.view !== 'closed' || state.opening || e.button > 0) return
    gsap.killTweensOf([cover, lens])
    coverDrag = { x: e.clientX, y: e.clientY, a: cover.a, t: performance.now(), moved: false, id: e.pointerId }
    front.setPointerCapture(e.pointerId)
  }
  function onCoverMove(e: PointerEvent) {
    if (!coverDrag || e.pointerId !== coverDrag.id) return
    const box = leafRect()
    const travel = PHONE.matches ? (e.clientY - coverDrag.y) / (box.h * 1.4) : (coverDrag.x - e.clientX) / (box.w * 1.4)
    if (Math.abs(e.clientX - coverDrag.x) + Math.abs(e.clientY - coverDrag.y) > 6) coverDrag.moved = true
    cover.a = clamp(coverDrag.a + travel * 180, 0, 180)
    lens.f = smooth(60, 175, cover.a)
  }
  function onCoverUp(e: PointerEvent) {
    if (!coverDrag || e.pointerId !== coverDrag.id) return
    const { moved } = coverDrag
    coverDrag = null
    if (!moved || cover.a > 60) open()
    else closeCover()
  }

  // ---- Shade --------------------------------------------------------------------------------
  function setShade(value: number) {
    gsap.killTweensOf(shade)
    shade.v = clamp(value, -0.03, 1.04)
    if (shade.v > 0.25 && !state.raised) set({ raised: true })
  }
  function raiseShade(to = 1, duration = 0.6) {
    gsap.killTweensOf(shade)
    if (to > 0.25 && !state.raised) set({ raised: true })
    tween(shade, { v: to, duration, ease: 'power2.inOut' })
  }
  const settleShade = () => {
    if (shade.v < 0 || shade.v > 1) tween(shade, { v: clamp(shade.v, 0, 1), duration: 0.25, ease: 'power2.out' })
  }

  let shadeDrag: { y: number; v: number; id: number; samples: { t: number; v: number }[] } | null = null
  const apertureHeight = () => {
    const ap = ART.aperture
    return (ap.y1 - ap.y0) * plane(PARALLAX.cabin).s
  }
  function onShadeDown(e: PointerEvent) {
    if (state.view === 'detail' || e.button > 0) return
    gsap.killTweensOf(shade)
    shadeDrag = { y: e.clientY, v: shade.v, id: e.pointerId, samples: [] }
    shadeHit.setPointerCapture(e.pointerId)
    root.toggleAttribute('data-grabbing', true)
  }
  function onShadeMove(e: PointerEvent) {
    if (!shadeDrag || e.pointerId !== shadeDrag.id) return
    let v = shadeDrag.v + (shadeDrag.y - e.clientY) / apertureHeight()
    // Past either end the shade resists instead of stopping dead.
    if (v > 1) v = 1 + 0.04 * (1 - Math.exp(-(v - 1) / 0.12))
    if (v < 0) v = -0.03 * (1 - Math.exp(v / 0.1))
    setShade(v)
    const now = performance.now()
    shadeDrag.samples.push({ t: now, v: shade.v })
    while (shadeDrag.samples.length > 2 && now - shadeDrag.samples[0].t > 80) shadeDrag.samples.shift()
  }
  function onShadeUp(e: PointerEvent) {
    if (!shadeDrag || e.pointerId !== shadeDrag.id) return
    const s = shadeDrag.samples
    shadeDrag = null
    root.toggleAttribute('data-grabbing', false)
    // A real shade is held by friction: it keeps a little of the flick, then stays where it is.
    const vel = s.length > 1 ? (s[s.length - 1].v - s[0].v) / Math.max(0.016, (s[s.length - 1].t - s[0].t) / 1000) : 0
    const to = clamp(shade.v + vel * 0.06, 0, 1)
    tween(shade, { v: to, duration: 0.28, ease: 'power2.out' })
  }
  function onShadeKey(e: KeyboardEvent) {
    const step = { ArrowUp: 0.1, ArrowRight: 0.1, ArrowDown: -0.1, ArrowLeft: -0.1 }[e.key]
    if (step !== undefined) { e.preventDefault(); raiseShade(clamp(Math.round((shade.v + step) * 10) / 10, 0, 1), 0.25) }
    else if (e.key === 'Home') { e.preventDefault(); raiseShade(0, 0.4) }
    else if (e.key === 'End') { e.preventDefault(); raiseShade(1, 0.4) }
  }

  // ---- Detail -------------------------------------------------------------------------------
  function inspect(index = state.focus) {
    if (state.view === 'closed') { gsap.killTweensOf([cover, lens]); cover.a = 180; lens.f = 1; set({ opening: true, view: 'spread' }) }
    if (state.view === 'detail') { focusIngredient(index); return }
    set({ view: 'detail', focus: index })
    // The loupe's close-up is the sunlit photo, so the shade goes up with the dolly.
    if (shade.v < 1) raiseShade(1, 0.6)
    gsap.killTweensOf(cam)
    tween(cam, { d: 1, duration: 0.9, ease: 'power3.inOut' })
    aimLoupe(index, false)
    gsap.killTweensOf(loupe, 'open')
    tween(loupe, { open: 1, duration: 0.34, delay: 0.85, ease: 'back.out(1.6)' })
  }
  function focusIngredient(index: number) {
    if (state.view !== 'detail') { inspect(index); return }
    if (!PINS[ids[index]]) return
    set({ focus: index })
    if (loupe.open < 0.5) { aimLoupe(index, false); gsap.killTweensOf(loupe, 'open'); tween(loupe, { open: 1, duration: 0.3, ease: 'back.out(1.6)' }) }
    else aimLoupe(index, true)
  }
  function next(step: 1 | -1 = 1) {
    focusIngredient((state.focus + step + ids.length) % ids.length)
  }
  function close() {
    if (state.view !== 'detail') return
    set({ view: 'spread' })
    gsap.killTweensOf(loupe, 'open')
    tween(loupe, { open: 0, duration: 0.12, ease: 'power2.in' })
    gsap.killTweensOf(cam)
    tween(cam, { d: 0, duration: 0.6, ease: 'power3.inOut' })
  }

  // ---- Touch marker (shown in the recorded take) --------------------------------------------
  function press(target: PressTarget) {
    const node = root.querySelector<HTMLElement>(`[data-press="${target}"]`)
    if (!node) return
    const a = node.getBoundingClientRect(), r = root.getBoundingClientRect()
    touch.style.left = `${a.left - r.left + a.width / 2}px`
    touch.style.top = `${a.top - r.top + a.height / 2}px`
    touch.dataset.state = ''
    void touch.offsetWidth
    touch.dataset.state = 'tap'
  }
  function holdShade(value: number | null) {
    if (value === null) { touch.dataset.state = 'lift'; return }
    setShade(value)
    const ap = ART.aperture
    const tl = toScreen({ x: ap.x0, y: ap.y0 }, PARALLAX.cabin), br = toScreen({ x: ap.x1, y: ap.y1 }, PARALLAX.cabin)
    const h = host.getBoundingClientRect(), r = root.getBoundingClientRect()
    touch.style.left = `${h.left - r.left + (tl.x + br.x) / 2}px`
    touch.style.top = `${h.top - r.top + br.y - clamp(shade.v, 0, 1) * (br.y - tl.y) - 6}px`
    if (touch.dataset.state !== 'hold') touch.dataset.state = 'hold'
  }

  // ---- Start --------------------------------------------------------------------------------
  let resolveReady!: () => void
  const ready = new Promise<void>(resolve => { resolveReady = resolve })
  const fonts = Promise.all([
    document.fonts.load('600 160px "Barlow Condensed"', 'Phở bò Breakfast above the clouds Điểm tâm trên những tầng mây'),
    document.fonts.load('500 24px "Barlow Condensed"', 'In the bowl Trong tô phở'),
    document.fonts.load('400 16px "Be Vietnam Pro"', 'Selected routes ữ ạ'),
  ]).catch(() => undefined).then(() => document.fonts.ready)

  const tick = () => paint()
  fonts.then(async () => {
    if (destroyed) return
    try {
      const s = await createStage(host, canvas)
      if (destroyed) { s.destroy(); return }
      stage = s
    } catch {
      // Pixi falls back to its canvas renderer without WebGL, so this is rare; the menu still works over the slate.
    }
    layout()
    clock0 = gsap.ticker.time
    gsap.ticker.add(tick)
    set({ phase: 'ready' })
    resolveReady()
  })

  front.addEventListener('pointerdown', onCoverDown)
  front.addEventListener('pointermove', onCoverMove)
  front.addEventListener('pointerup', onCoverUp)
  front.addEventListener('pointercancel', onCoverUp)
  shadeHit.addEventListener('pointerdown', onShadeDown)
  shadeHit.addEventListener('pointermove', onShadeMove)
  shadeHit.addEventListener('pointerup', onShadeUp)
  shadeHit.addEventListener('pointercancel', onShadeUp)
  shadeHit.addEventListener('keydown', onShadeKey)
  shadeHit.addEventListener('lostpointercapture', settleShade)

  const resize = new ResizeObserver(() => layout())
  resize.observe(host)
  const onWindowResize = () => layout()
  window.addEventListener('resize', onWindowResize)

  const api: CabinApi = {
    ready, open, setShade, raiseShade, holdShade, inspect, focusIngredient, next, close, press,
    state: () => state,
  }
  return {
    api,
    destroy() {
      destroyed = true
      gsap.ticker.remove(tick)
      resize.disconnect()
      window.removeEventListener('resize', onWindowResize)
      gsap.killTweensOf([cover, lens, shade, cam, loupe])
      ctx.revert()
      stage?.destroy()
      stage = null
    },
  }
}

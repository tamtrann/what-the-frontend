import gsap from 'gsap'
import type { Content, DishId } from './content'
import { PINS } from './pins'

export type View = 'hero' | 'menu' | 'detail'

export type TableState = {
  phase: 'loading' | 'intro' | 'ready'
  /** The plate has landed and the hero price has rolled in. */
  priced: boolean
  view: View
  selected: DishId
  /** The ingredient the loupe is on. */
  focus: number
  /** The sharper detail photos have been requested. */
  hi: boolean
}

export type PressTarget = 'more' | 'inspect' | 'close' | 'next' | 'prev' | 'home' | `dish-${DishId}` | `chip-${number}`

export type TableApi = {
  /** Resolves once fonts and photos are in and the intro has started. */
  ready: Promise<void>
  showMenu(): void
  showHero(): void
  select(id: DishId): void
  inspect(id?: DishId): void
  focusIngredient(index: number): void
  next(step?: 1 | -1): void
  close(): void
  press(target: PressTarget): void
  state(): TableState
}

type Pt = { x: number; y: number }
type Layout = {
  /** Design units: desktop is a 1440 × 900 frame, phone a fixed 390 × 450 px photo stage. */
  heroCenter: Pt; heroPxCm: number
  menuPxCm: number; menu: Pt[]
  detailCenter: Pt; detailPxCm: number
  loupeR: number; labelGap: number
}

const DESKTOP: Layout = {
  heroCenter: { x: 1190, y: 470 }, heroPxCm: 760 / 26,
  menuPxCm: 300 / 26, menu: [{ x: 820, y: 300 }, { x: 1200, y: 300 }, { x: 820, y: 650 }, { x: 1200, y: 650 }],
  detailCenter: { x: 1010, y: 470 }, detailPxCm: 23.8,
  loupeR: 105, labelGap: 12,
}
const PHONE: Layout = {
  heroCenter: { x: 250, y: 225 }, heroPxCm: 340 / 26,
  menuPxCm: 5.8, menu: [{ x: 105, y: 88 }, { x: 285, y: 88 }, { x: 105, y: 318 }, { x: 285, y: 318 }],
  detailCenter: { x: 195, y: 220 }, detailPxCm: 330 / 26,
  loupeR: 56, labelGap: 6,
}

export const initialState = (content: Content): TableState =>
  ({ phase: 'loading', priced: false, view: 'hero', selected: content.initial, focus: 0, hi: false })

const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches
const isPhone = () => window.matchMedia('(max-width: 760px)').matches
const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

/**
 * Runs the hero. One owner per animated value: `cam.t` (the camera rising from one plate to the
 * whole meal), `drop.v` (the plate setting down), `ring` (the selection ring), `lift.t` (the
 * chosen plate lifting into the detail view), each detail layer's opacity and blur, and `loupe`.
 * Everything else is CSS driven by state.
 */
export function createTable(root: HTMLElement, content: Content, onState: (s: TableState) => void) {
  const q = <T extends Element = HTMLElement>(sel: string) => root.querySelector<T>(sel)!
  const qa = <T extends Element = HTMLElement>(sel: string) => [...root.querySelectorAll<T>(sel)]
  const stage = q('[data-el="stage"]')
  const cam = q('[data-el="cam"]')
  const detail = q('[data-el="detail"]')
  const ring = q('[data-el="ring"]')
  const loupeEl = q('[data-el="loupe"]')
  const leader = q<SVGLineElement>('[data-el="leader"]')
  const touch = q('[data-el="touch"]')
  const navButtons = qa<HTMLElement>('.so-detail-nav button')
  const ids = content.dishes.map(d => d.id)
  const dishOf = (id: DishId) => content.dishes.find(d => d.id === id)!
  const ctx = gsap.context(() => {}, root)
  let state = initialState(content)
  let destroyed = false
  const set = (patch: Partial<TableState>) => {
    state = { ...state, ...patch }
    root.dataset.view = state.view
    if (!destroyed) onState(state)
  }
  const tween = (target: object, vars: gsap.TweenVars) => {
    if (reduced()) { gsap.set(target, { ...vars, duration: 0, delay: 0 }); vars.onUpdate?.call(null); vars.onComplete?.call(null); return }
    ctx.add(() => gsap.to(target, vars))
  }

  // ---- Geometry -----------------------------------------------------------------------------
  let L = DESKTOP, u = 1, ox = 0, oy = 0, W = 0, H = 0
  const map = (p: Pt): Pt => ({ x: ox + p.x * u, y: oy + p.y * u })
  const frameCm = () => Number(getComputedStyle(root).getPropertyValue('--frame-cm')) || 32
  const menuAt = (id: DishId) => map(L.menu[ids.indexOf(id)] ?? L.menu[0])

  function layout() {
    L = isPhone() ? PHONE : DESKTOP
    const r = stage.getBoundingClientRect()
    W = r.width; H = r.height
    // Phone dishes keep fixed pixel sizes at every width; the 390 px composition is centred.
    if (L === PHONE) { u = 1; ox = (W - 390) / 2; oy = 0 }
    else { u = Math.min(W / 1440, H / 900); ox = (W - 1440 * u) / 2; oy = (H - 900 * u) / 2 }
    const fcm = frameCm()
    const k = L.heroPxCm / L.menuPxCm
    const hero = L.heroCenter, first = L.menu[ids.indexOf(content.initial)] ?? L.menu[0]
    // World space is hero scale: the first dish sits where the hero shows it, and the others sit
    // where the menu puts them relative to it, magnified to hero scale (off frame at first).
    const fHero = fcm * L.heroPxCm * u
    qa('[data-el="cam"] [data-dish]').forEach(el => {
      const i = ids.indexOf(el.dataset.dish as DishId)
      const m = L.menu[i]
      const w = map({ x: hero.x + (m.x - first.x) * k, y: hero.y + (m.y - first.y) * k })
      Object.assign(el.style, { left: `${w.x - fHero / 2}px`, top: `${w.y - fHero / 2}px`, width: `${fHero}px`, height: `${fHero}px` })
    })
    const mPx = L.menuPxCm * u
    qa('[data-label]').forEach(el => {
      const id = el.dataset.label as DishId, d = dishOf(id), c = menuAt(id)
      Object.assign(el.style, { left: `${c.x}px`, top: `${c.y + (d.sizeCm * mPx) / 2 + L.labelGap * u}px` })
    })
    qa('[data-hit]').forEach(el => {
      const id = el.dataset.hit as DishId, d = dishOf(id), c = menuAt(id), s = d.sizeCm * mPx
      Object.assign(el.style, { left: `${c.x - s / 2}px`, top: `${c.y - s / 2}px`, width: `${s}px`, height: `${s}px` })
    })
    const F = fcm * L.detailPxCm * u, D = map(L.detailCenter)
    Object.assign(detail.style, { left: `${D.x - F / 2}px`, top: `${D.y - F / 2}px`, width: `${F}px`, height: `${F}px` })
    const R = L.loupeR * u
    Object.assign(loupeEl.style, { width: `${2 * R}px`, height: `${2 * R}px` })
    placeRing(true)
    paintCam(); paintLift()
    aimLoupe(state.focus, false)
  }

  // ---- Camera: one plate → the whole meal ---------------------------------------------------
  // The camera always frames the selected dish in the hero, so going back to the hero zooms into
  // whichever dish the name and price show. In the meal (t = 1) every anchor gives the same frame.
  const cam_ = { t: 0 }
  function paintCam() {
    const t = cam_.t
    const s = Math.pow(L.menuPxCm / L.heroPxCm, t)
    const k = L.heroPxCm / L.menuPxCm
    const hero = L.heroCenter, first = L.menu[ids.indexOf(content.initial)] ?? L.menu[0]
    const m = L.menu[ids.indexOf(state.selected)] ?? first
    const anchor = map({ x: hero.x + (m.x - first.x) * k, y: hero.y + (m.y - first.y) * k })
    const H0 = map(hero), M = map(m)
    const cx = lerp(H0.x, M.x, t), cy = lerp(H0.y, M.y, t)
    cam.style.transform = `translate(${cx - anchor.x * s}px, ${cy - anchor.y * s}px) scale(${s})`
    qa('[data-el="cam"] [data-dish]').forEach(el => el.toggleAttribute('data-focus', el.dataset.dish === state.selected))
    root.style.setProperty('--cam', t.toFixed(4))
    // The selection ring only appears once the camera has come to rest on the meal.
    root.toggleAttribute('data-settled', t >= 0.999)
  }

  // ---- Selection ring ----------------------------------------------------------------------
  const ringPos = { x: 0, y: 0, r: 0 }
  const paintRing = () => { ring.style.transform = `translate(${ringPos.x - ringPos.r}px, ${ringPos.y - ringPos.r}px)`; ring.style.width = ring.style.height = `${ringPos.r * 2}px` }
  function placeRing(instant = false) {
    const d = dishOf(state.selected), c = menuAt(d.id)
    const to = { x: c.x, y: c.y, r: (d.sizeCm * L.menuPxCm * u) / 2 + 9 * u }
    gsap.killTweensOf(ringPos)
    if (instant) { Object.assign(ringPos, to); paintRing(); return }
    tween(ringPos, { ...to, duration: 0.45, ease: 'power3.inOut', onUpdate: paintRing })
  }

  // ---- Lift: the chosen dish rises from its place into the detail view ----------------------
  const lift = { t: 0 }
  function paintLift() {
    const F = frameCm() * L.detailPxCm * u, D = map(L.detailCenter)
    const c = menuAt(state.selected), from = (frameCm() * L.menuPxCm * u) / F
    const t = lift.t
    const k = Math.pow(from, 1 - t)
    detail.style.transform = `translate(${lerp(c.x - D.x, 0, t)}px, ${lerp(c.y - D.y, 0, t)}px) scale(${k})`
    root.style.setProperty('--lift', t.toFixed(4))
    const lifted = t > 0.001
    detail.toggleAttribute('data-lifted', lifted)
    qa('[data-el="cam"] [data-dish]').forEach(el => el.toggleAttribute('data-away', lifted && el.dataset.dish === state.selected))
  }

  // ---- Loupe: a 2.4× circle on the sharper photo, outside the pin, with a leader line ----------
  // The pin glides with u and v. The loupe's own spot (cx, cy) is chosen once per ingredient and
  // glides alongside, so it never jumps between candidate spots mid-move.
  const loupe = { u: 0.5, v: 0.5, cx: 0, cy: 0, open: 0 }
  const pinAt = (pu: number, pv: number) => {
    const F = frameCm() * L.detailPxCm * u, D = map(L.detailCenter)
    return { x: D.x - F / 2 + pu * F, y: D.y - F / 2 + pv * F }
  }
  /** Outward from the dish first, then turning away from it in 45° steps on either side. A spot
   *  counts only if the loupe stays in frame and clear of the prev, next and close buttons. */
  function spotFor(pu: number, pv: number): Pt {
    const F = frameCm() * L.detailPxCm * u, D = map(L.detailCenter), R = L.loupeR * u
    const P = pinAt(pu, pv)
    let dx = P.x - D.x, dy = P.y - D.y
    const len = Math.hypot(dx, dy)
    if (len < F * 0.08) { dx = 0.7; dy = -0.7 } else { dx /= len; dy /= len }
    const gap = R + 26 * u
    const top = L === PHONE ? R + 40 : R + 104 * u, bottom = H - R - 48 * u
    const s = stage.getBoundingClientRect()
    const buttons = navButtons.map(b => {
      const r = b.getBoundingClientRect()
      return { x: r.left - s.left + r.width / 2, y: r.top - s.top + r.height / 2, r: r.width / 2 }
    })
    const fits = (c: Pt) => c.x >= R + 8 && c.x <= W - R - 8 && c.y >= top && c.y <= bottom
      && buttons.every(b => Math.hypot(c.x - b.x, c.y - b.y) > R + b.r + 10 * u)
    const options = [0, 45, -45, 90, -90, 135, -135, 180].map(deg => {
      const a = (deg * Math.PI) / 180
      return { x: P.x + (dx * Math.cos(a) - dy * Math.sin(a)) * gap, y: P.y + (dx * Math.sin(a) + dy * Math.cos(a)) * gap }
    })
    const pick = options.find(fits) ?? options[0]
    return { x: clamp(pick.x, R + 8, W - R - 8), y: clamp(pick.y, top, bottom) }
  }
  /** The label sits on the side of the loupe away from the pin; it slides there with the loupe. */
  function placeLabel(spot: Pt, pin: Pt) {
    const R = L.loupeR * u, label = loupeEl.firstElementChild as HTMLElement | null
    const h = label?.offsetHeight ?? 28 * u
    loupeEl.style.setProperty('--ly', `${spot.y < pin.y ? -(h + 10 * u) : 2 * R + 10 * u}px`)
  }
  function paintLoupe() {
    const F = frameCm() * L.detailPxCm * u, R = L.loupeR * u
    const P = pinAt(loupe.u, loupe.v), Lc = { x: loupe.cx, y: loupe.cy }
    const size = F * 2.4
    loupeEl.style.left = `${Lc.x - R}px`
    loupeEl.style.top = `${Lc.y - R}px`
    loupeEl.style.backgroundSize = `${size}px ${size}px`
    loupeEl.style.backgroundPosition = `${R - loupe.u * size}px ${R - loupe.v * size}px`
    loupeEl.style.transform = `scale(${0.4 + 0.6 * loupe.open})`
    loupeEl.style.opacity = String(Math.min(1, loupe.open * 1.6))
    const nx = Lc.x - P.x, ny = Lc.y - P.y, nl = Math.hypot(nx, ny) || 1
    const rim = R * (0.4 + 0.6 * loupe.open)
    leader.setAttribute('x1', String(P.x)); leader.setAttribute('y1', String(P.y))
    leader.setAttribute('x2', String(Lc.x - (nx / nl) * rim)); leader.setAttribute('y2', String(Lc.y - (ny / nl) * rim))
    leader.style.opacity = String(loupe.open)
  }
  function aimLoupe(index: number, glide: boolean) {
    const pin = PINS[state.selected][index]
    if (!pin) return
    const spot = spotFor(pin.u, pin.v)
    placeLabel(spot, pinAt(pin.u, pin.v))
    gsap.killTweensOf(loupe, 'u,v,cx,cy')
    if (!glide) { Object.assign(loupe, { u: pin.u, v: pin.v, cx: spot.x, cy: spot.y }); paintLoupe(); return }
    tween(loupe, { u: pin.u, v: pin.v, cx: spot.x, cy: spot.y, duration: 0.5, ease: 'power3.inOut', onUpdate: paintLoupe })
  }
  function openLoupe(delay: number) {
    gsap.killTweensOf(loupe, 'open')
    tween(loupe, { open: 1, duration: 0.34, delay, ease: 'back.out(1.6)', onUpdate: paintLoupe })
  }
  function closeLoupe(duration = 0.16) {
    gsap.killTweensOf(loupe, 'open')
    tween(loupe, { open: 0, duration, ease: 'power2.in', onUpdate: paintLoupe })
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

  // ---- Intro --------------------------------------------------------------------------------
  const drop = { v: 0 }
  const paintDrop = () => root.style.setProperty('--drop', drop.v.toFixed(4))
  let resolveReady!: () => void
  const ready = new Promise<void>(resolve => { resolveReady = resolve })
  const fonts = Promise.all([
    document.fonts.load('800 120px "Phudu Variable"', 'TRỨNG CHIÊN HÀNH DƯỢNG BẦU ƯỢ Ồ Ặ Ữ Ơ 0123456789'),
    document.fonts.load('400 16px "Be Vietnam Pro"', 'Giá ghi trên phiếu ữ đồng'),
    document.fonts.load('600 16px "Be Vietnam Pro"', 'Xem thêm thực đơn'),
  ]).catch(() => undefined).then(() => document.fonts.ready)
  // Wait for each photo to load, then give decoding a short head start. decode() can stay pending
  // in a page that is not painting, so it never holds the intro back for long.
  const settle = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))
  const images = qa<HTMLImageElement>('[data-el="cam"] img').map(img =>
    (img.complete ? Promise.resolve() : new Promise<void>(resolve => {
      img.addEventListener('load', () => resolve(), { once: true })
      img.addEventListener('error', () => resolve(), { once: true })
    })).then(() => Promise.race([img.decode().catch(() => undefined), settle(600)])))

  Promise.all([fonts, ...images]).then(() => {
    if (destroyed) return
    layout()
    set({ phase: 'intro' })
    if (reduced()) {
      drop.v = 1; paintDrop()
      set({ priced: true, phase: 'ready' })
    } else {
      ctx.add(() => {
        gsap.timeline()
          .to(drop, { v: 1, duration: 0.6, ease: 'power2.in', onUpdate: paintDrop }, 0.3)
          .call(() => set({ priced: true }), [], 0.9)
          .call(() => set({ phase: 'ready' }), [], 1.8)
      })
    }
    resolveReady()
  })

  // ---- Views --------------------------------------------------------------------------------
  function showMenu() {
    if (state.view === 'detail') { close(); return }
    if (state.view === 'menu') return
    set({ view: 'menu', hi: true })
    gsap.killTweensOf(cam_)
    tween(cam_, { t: 1, duration: 1.0, ease: 'power3.inOut', onUpdate: paintCam })
  }
  function showHero() {
    if (state.view === 'detail') close(true)
    if (state.view === 'hero' && cam_.t === 0) return
    set({ view: 'hero' })
    gsap.killTweensOf(cam_)
    tween(cam_, { t: 0, duration: 0.8, ease: 'power3.inOut', onUpdate: paintCam })
  }

  // The detail photo changes in place with a brief blur; nothing moves.
  const layer = (id: DishId) => detail.querySelector<HTMLElement>(`[data-layer="${id}"]`)
  let swapping: gsap.core.Timeline | null = null
  function swapLayers(from: DishId, to: DishId) {
    const a = layer(from), b = layer(to)
    swapping?.progress(1)
    if (!a || !b) return
    if (reduced()) { gsap.set(a, { opacity: 0, filter: 'blur(0px)' }); gsap.set(b, { opacity: 1, filter: 'blur(0px)' }); return }
    ctx.add(() => {
      swapping = gsap.timeline({ onComplete: () => { swapping = null } })
        .fromTo(b, { opacity: 0, filter: 'blur(4px)' }, { opacity: 1, filter: 'blur(0px)', duration: 0.42, ease: 'power2.out' }, 0)
        .fromTo(a, { opacity: 1, filter: 'blur(0px)' }, { opacity: 0, filter: 'blur(4px)', duration: 0.36, ease: 'power2.in' }, 0)
        .set(a, { filter: 'blur(0px)' })
    })
  }

  function select(id: DishId) {
    if (id === state.selected) return
    const from = state.selected
    set({ selected: id, focus: 0 })
    paintCam()
    placeRing()
    swapLayers(from, id)
    if (state.view === 'detail') {
      paintLift()
      gsap.killTweensOf(loupe, 'open')
      tween(loupe, { open: 0, duration: 0.14, ease: 'power2.in', onUpdate: paintLoupe, onComplete: () => { aimLoupe(0, false); openLoupe(0.12) } })
    }
  }

  function inspect(id?: DishId) {
    if (state.view === 'hero') { gsap.killTweensOf(cam_); cam_.t = 1; paintCam(); set({ view: 'menu', hi: true }) }
    if (id && id !== state.selected) select(id)
    if (state.view === 'detail') return
    set({ view: 'detail', focus: 0, hi: true })
    aimLoupe(0, false)
    gsap.killTweensOf(lift)
    tween(lift, { t: 1, duration: 0.45, ease: 'power3.out', onUpdate: paintLift })
    openLoupe(0.35)
  }

  function focusIngredient(index: number) {
    if (state.view !== 'detail') inspect()
    if (!PINS[state.selected][index]) return
    set({ focus: index })
    if (loupe.open < 0.5) { aimLoupe(index, false); openLoupe(0) } else aimLoupe(index, true)
  }

  function next(step: 1 | -1 = 1) {
    const i = ids.indexOf(state.selected)
    select(ids[(i + step + ids.length) % ids.length])
  }

  function close(instant = false) {
    if (state.view !== 'detail') return
    set({ view: 'menu' })
    closeLoupe()
    gsap.killTweensOf(lift)
    if (instant) { lift.t = 0; paintLift(); return }
    tween(lift, { t: 0, duration: 0.3, ease: 'power2.out', onUpdate: paintLift })
  }

  const resize = new ResizeObserver(() => layout())
  resize.observe(stage)
  // A viewport change across the phone breakpoint must re-run the layout even if the stage box
  // happens to report no change.
  const onWindowResize = () => layout()
  window.addEventListener('resize', onWindowResize)

  const api: TableApi = {
    ready, showMenu, showHero, select, inspect, focusIngredient, next, close: () => close(), press,
    state: () => state,
  }
  return {
    api,
    destroy() {
      destroyed = true
      resize.disconnect()
      window.removeEventListener('resize', onWindowResize)
      gsap.killTweensOf([cam_, drop, ringPos, lift, loupe])
      ctx.revert()
    },
  }
}

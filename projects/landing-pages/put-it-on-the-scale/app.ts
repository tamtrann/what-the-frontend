import { gsap } from 'gsap'
import { Flip } from 'gsap/Flip'
import * as THREE from 'three'
import { CONTENT, formatVnd, weightsOf, type Content, type ProductId } from './content'
import { Heap } from './heap'
import { pickTier, type Tier } from './look'
import { MANGOSTEEN_R, PRODUCE, mangosteenMesh, onTray, type Built } from './produce'
import { createHero, mangosteenSpec, wholeSpec, type Hero, type HeroPose } from './scale'
import { WeightSelector } from './selector'
import { Stage, mixShot, shotFor, type Shot, type View } from './stage'

gsap.registerPlugin(Flip)

/** Stills rendered from this page's own scene, shown when WebGL is unavailable (see `debug.fallbacks`). */
const FALLBACKS = import.meta.glob<string>('./assets/fallback/*.webp', { eager: true, query: '?url', import: 'default' })
const fallbackUrl = (name: string) => FALLBACKS[`./assets/fallback/${name.replace(':', '-')}.webp`]

/**
 * The page controller. It owns the overlay stage and prints every product slot, and it plays the
 * page's motion:
 * - a category tap rearranges the product cards in place;
 * - a fruit card's clip grows into the product panel while its shared parts (picture, name,
 *   price, plus button) fit onto their places, and the printed card hands over to the live
 *   diorama, which lifts into the full tray with the scale;
 * - dragging across the weight cards drops fruit onto the pan;
 * - Add to basket flies a fruit from the pan to its new basket row (or into the Add bar on a phone);
 * - Checkout turns the basket into the order timeline.
 */

export const TOKENS = {
  green: '#007E42',
  greenDeep: '#006133',
  greenMid: '#3C9263',
  tint: '#D8ECD4',
  wash: '#EEF5EF',
  page: '#E9EFEB',
  ink: '#16301F',
  yellow: '#F9B117',
  cream: '#F7F2E8',
}

/** How each kind of slot frames its subject. */
export const VIEWS: Record<string, View> = {
  card: { cx: 0.5, cy: 0.56, size: 0.98, yaw: 30, elevation: 26 },
  tile: { cx: 0.5, cy: 0.54, size: 0.92, yaw: 30, elevation: 24 },
  banner: { cx: 0.5, cy: 0.53, size: 0.8, yaw: 28, elevation: 22 },
  thumb: { cx: 0.5, cy: 0.54, size: 0.92, yaw: 30, elevation: 26 },
  hero: { cx: 0.5, cy: 0.56, size: 0.92, yaw: 24, elevation: 25 },
}

/** The parts of the card that become parts of the panel. */
const SHARED = ['art', 'name', 'price', 'add'] as const
const OPEN = { morph: 0.6, lift: 0.75, rise: 0.4, drop: 0.85, split: 1.0 }
const FLIGHT = 0.75
/** How long one product takes to drop into its slot in the opening, seconds. */
const INTRO_DROP = 0.5

export type Line = { product: ProductId; kg?: number; qty: number }
export type ShopState = { view: 'home' | 'detail'; product: ProductId; kg: number }

export type ShopApi = {
  ready: Promise<void>
  selectCategory(id: string | null): void
  open(product?: ProductId): void
  close(): void
  /** Springs the outline to weight card `index`, as a tap does. */
  pickWeight(index: number): void
  weight: {
    grab(): void
    /** Drags by `cards` card pitches from the grab point. */
    drag(cards: number): void
    release(velocityCards?: number): void
  }
  addToBasket(): void
  checkout(): void
  /** Drops every product onto its slot, the page's opening beat. */
  intro(): void
  /** A pressed look on whatever matches `selector`, for scripted taps. */
  press(selector: string): void
  state(): ShopState & { opening: boolean; fruit: number; needle: number; flying: boolean; intro: boolean }
}

export type ShopHooks = {
  /** Each commits its change to the DOM synchronously. */
  setView(view: ShopState['view'], product: ProductId): void
  setKg(kg: number): void
  setCategory(id: string | null): void
  addLine(line: Line): void
  setOrder(placed: boolean): void
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const mixView = (a: View, b: View, t: number): View => ({
  cx: lerp(a.cx, b.cx, t), cy: lerp(a.cy, b.cy, t), size: lerp(a.size, b.size, t), yaw: lerp(a.yaw, b.yaw, t), elevation: lerp(a.elevation, b.elevation, t),
})
const lineKey = (line: Line) => `${line.product}-${line.kg ?? 'pack'}`

/** One fruit alone, framed on its own centre, for the flight to the basket and the basket row. */
function single(id: ProductId): Built {
  if (id === 'mangosteen') {
    const root = new THREE.Group()
    const mesh = mangosteenMesh()
    mesh.scale.setScalar(MANGOSTEEN_R)
    root.add(mesh)
    return { root, radius: MANGOSTEEN_R * 1.25, centre: MANGOSTEEN_R * 0.86 }
  }
  return PRODUCE[id]()
}

export function createShop(root: HTMLElement, canvas: HTMLCanvasElement, initial: ShopState, hooks: ShopHooks, content: Content = CONTENT, options: { pixelRatio?: number; tier?: Tier; intro?: boolean } = {}) {
  const query = new URLSearchParams(location.search)
  const tier = options.tier ?? pickTier()
  const reduced = query.has('reduce') || window.matchMedia('(prefers-reduced-motion: reduce)').matches
  /** The basket column shows beside the page only on wide screens; elsewhere a panel covers it. */
  const wideBasket = () => window.matchMedia('(min-width: 1300px)').matches
  let stage: Stage | null = null
  const heroes = new Map<ProductId, Hero>()
  let state = { ...initial }
  let disposed = false
  let raf = 0
  let last = 0
  let manual = false
  const weighed = (Object.keys(content.products) as ProductId[]).filter(id => content.products[id].weighed)
  const weightsFor = (id: ProductId) => weightsOf(content.products[id], content)
  let weights = weightsFor(state.product)
  const indexOf = (kg: number) => Math.max(0, weights.findIndex(w => Math.abs(w.kg - kg) < 1e-6))
  let sel = new WeightSelector(weights.map(w => w.kg), indexOf(state.kg), reduced)
  const heap = new Heap(reduced)
  const pose: HeroPose = state.view === 'detail' ? { lift: 1, rise: 1, split: 1 } : { lift: 0, rise: 0, split: 0 }
  /** True while the overlay draws the hero live. */
  let live = state.view === 'detail'
  let tl: gsap.core.Timeline | null = null
  let shownPrice = 0
  let selected = sel.selected
  let tabRect: DOMRect | null = null
  let flight: { id: string; t: number; from: Shot; line: string } | null = null
  /** The opening drop: each print slot's subject falls in live, then hands over to its print. */
  let intro: { t: number; slots: { el: HTMLCanvasElement; delay: number }[] } | null = null
  /** True once the open has dropped the first fruit: from then on the pan follows the outline. */
  let dropped = state.view === 'detail'

  try {
    if (query.get('webgl') === '0') throw Error('WebGL off for QA')
    stage = new Stage(canvas, tier, options.pixelRatio)
  } catch {
    root.dataset.webgl = 'off'
  }

  if (stage) {
    const colors = {
      body: TOKENS.green, bodyDeep: TOKENS.greenDeep, dial: TOKENS.cream, ink: TOKENS.ink, hub: TOKENS.yellow,
      pan: '#C9D8CE', tray: '#E6D3A8', trayRim: '#D6BC88',
    }
    for (const id of Object.keys(PRODUCE) as ProductId[]) {
      stage.add(`bare:${id}`, PRODUCE[id]())
      stage.add(`one:${id}`, single(id))
      if (weighed.includes(id)) {
        const hero = createHero(colors, id === 'mangosteen' ? mangosteenSpec() : wholeSpec(id, PRODUCE[id]))
        heroes.set(id, hero)
        stage.add(`hero:${id}`, hero)
      } else {
        const built = PRODUCE[id]()
        stage.add(`tray:${id}`, onTray(built, built.radius * 1.08))
      }
    }
  }

  const hero = () => heroes.get(state.product) ?? null
  const q = <T extends Element = HTMLElement>(selector: string) => root.querySelector<T>(selector)
  const cardOf = (product: ProductId) => q(`[data-product-card="${product}"]`)
  const shared = (side: 'card' | 'panel', part: string) =>
    side === 'card' ? cardOf(state.product)?.querySelector<HTMLElement>(`[data-card="${part}"]`) ?? null : q(`[data-panel="${part}"]`)
  const each = () => content.products[state.product].weighed?.each ?? 1000
  const countFor = (kg: number) => Math.round((kg * 1000) / each())
  /** The price of what the outline has picked, which is what falls onto the pan. */
  const priceTarget = () => (countFor(sel.kg) * each()) / 1000 * content.products[state.product].price
  const d = reduced ? 0.01 : 1

  /* ------------------------------------------------------------ printing */

  /** Prints `[data-print]` canvases; with `fresh`, only ones not printed yet. */
  function printSlots(fresh = false) {
    if (!stage) return
    const slots = root.querySelectorAll<HTMLCanvasElement>(fresh ? 'canvas[data-print]:not([data-printed])' : 'canvas[data-print]')
    slots.forEach(slot => {
      slot.style.width = ''
      slot.style.height = ''
    })
    slots.forEach(slot => {
      const r = slot.getBoundingClientRect()
      if (r.width < 2 || r.height < 2) return
      const id = slot.dataset.print!
      // A fruit card prints its hero diorama in the card pose.
      const h = id.startsWith('hero:') ? heroes.get(id.slice(5) as ProductId) : null
      if (h) {
        h.setPose({ lift: 0, rise: 0, split: 0 })
        h.setHeap([])
      }
      stage!.print(id, VIEWS[slot.dataset.frame ?? 'card'], r.width, r.height, slot.dataset.bg ?? '#ffffff', slot)
      slot.style.width = `${r.width}px`
      slot.style.height = `${r.height}px`
      slot.dataset.printed = ''
    })
    applyHero()
    stage.clear()
  }

  /* ------------------------------------------------------------ the frame */

  function applyHero() {
    const h = hero()
    if (!h) return
    h.setPose(pose)
    h.setHeap(heap.pose())
    h.setDial(heap.angle, heap.dip)
  }

  /** A rectangle in whole device pixels, where the browser paints a print canvas (it floors fractional offsets). */
  function snapped(r: DOMRect) {
    const dpr = stage?.pixelRatio ?? 1
    // Chromium snaps a print canvas to the nearest device pixel, and an exact half down: .94 went up
    // (a floor was a pixel short, 11% handoff difference) while .5 had stayed down.
    const snap = (v: number) => Math.ceil(v * dpr - 0.5 - 1e-3) / dpr
    return { x: snap(r.left), y: snap(r.top), w: Math.round(r.width * dpr) / dpr, h: Math.round(r.height * dpr) / dpr }
  }

  /** The element the live hero is framed in: the panel's picture, or the card's in the card pose. */
  function artRect() {
    const el = (pose.lift < 1e-4 ? shared('card', 'art') : null) ?? shared('panel', 'art') ?? shared('card', 'art')
    return el ? snapped(el.getBoundingClientRect()) : null
  }

  const heroShot = (rect: ReturnType<typeof artRect>) => shotFor(rect!, mixView(VIEWS.card, VIEWS.hero, pose.lift))

  /** Where a flying fruit lands: its basket row's picture, or the Add bar's on a phone. */
  function landing(line: string) {
    const row = q(`[data-line="${line}"] .bhx-thumb`)
    if (row && row.offsetParent && wideBasket()) return row
    return Array.from(root.querySelectorAll<HTMLElement>('[data-add-thumb]')).find(el => el.offsetParent) ?? null
  }

  function draw() {
    if (!stage || disposed) return
    stage.clear()
    if (live && hero()) {
      const rect = artRect()
      if (rect) {
        applyHero()
        stage.draw(`hero:${state.product}`, heroShot(rect), rect)
      }
    }
    if (intro) {
      for (const { el, delay } of intro.slots) {
        const u = (intro.t - delay) / INTRO_DROP
        if (u < 0 || u >= 1) continue
        const id = el.dataset.print!
        const rect = snapped(el.getBoundingClientRect())
        const radius = id.startsWith('hero:') ? heroes.get(id.slice(5) as ProductId)?.radius ?? 0.3 : 0.3
        // Falls in from above the slot, lands at 70% of the time, squashes and settles.
        const fall = u < 0.7 ? 1 - Math.pow(u / 0.7, 2) : 0
        const settle = u < 0.7 ? 0 : (u - 0.7) / 0.3
        const squash = u < 0.7 ? -0.06 * (u / 0.7) : 0.14 * Math.exp(-settle * 4) * Math.cos(settle * Math.PI * 2)
        stage.draw(id, shotFor(rect, VIEWS[el.dataset.frame ?? 'card']), rect, el.dataset.bg, Math.min(1, u * 1.3), { y: fall * radius * 2.2, squash })
      }
    }
    if (flight) {
      const target = landing(flight.line)
      if (target) {
        const to = shotFor(snapped(target.getBoundingClientRect()), VIEWS.thumb)
        const t = flight.t
        const e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2
        const shot = mixShot(flight.from, to, e)
        // An arc: up and over, highest a little before halfway.
        shot.y -= Math.sin(Math.PI * Math.pow(e, 0.85)) * Math.min(120, Math.abs(to.x - flight.from.x) * 0.1 + 60)
        shot.yaw += (1 - e) * 120
        stage.draw(flight.id, shot, undefined, undefined, Math.max(0, (e - 0.75) / 0.25))
      }
    }
  }

  function updateWeightUi() {
    const group = q('.bhx-weights')
    const outline = q('.bhx-weight-sel')
    const cards = group ? Array.from(group.querySelectorAll<HTMLElement>('.bhx-weight')) : []
    if (outline && cards.length > 1) {
      const pitch = cards[1].offsetLeft - cards[0].offsetLeft
      outline.style.width = `${cards[0].offsetWidth}px`
      outline.style.height = `${cards[0].offsetHeight}px`
      outline.style.transform = `translate3d(${cards[0].offsetLeft + sel.pos * pitch}px, ${cards[0].offsetTop}px, 0)`
    }
    // The price rolls toward the price of what the outline has picked.
    const target = priceTarget()
    root.querySelectorAll('[data-price]').forEach(el => { el.textContent = formatVnd(Math.round(shownPrice / 100) * 100, content.locale) })
    if (Math.abs(target - shownPrice) < 50) shownPrice = target
    if (sel.selected !== selected) {
      selected = sel.selected
      state = { ...state, kg: weights[selected].kg }
      hooks.setKg(state.kg)
    }
  }

  function step(dt: number) {
    sel.step(dt)
    if (state.view === 'detail' && dropped) heap.target = countFor(sel.kg)
    heap.step(dt)
    const target = priceTarget()
    shownPrice = reduced ? target : shownPrice + (target - shownPrice) * Math.min(1, dt * 14)
    if (flight) {
      flight.t = Math.min(1, flight.t + dt / (FLIGHT * d))
      if (flight.t >= 1) land()
    }
    if (intro) {
      intro.t += dt
      for (const s of intro.slots) if (intro.t >= s.delay + INTRO_DROP) s.el.style.visibility = ''
      if (intro.slots.every(s => intro!.t >= s.delay + INTRO_DROP)) intro = null
    }
  }

  function playIntro() {
    if (!stage || reduced || state.view !== 'home') return
    const visible = (sel: string) => Array.from(root.querySelectorAll<HTMLCanvasElement>(sel)).filter(el => el.getClientRects().length && el.getBoundingClientRect().bottom > 0 && el.getBoundingClientRect().top < innerHeight)
    // The banner's pomelo first, then the tiles, the cards and the basket, with uneven gaps.
    const groups = [visible('.bhx-banner canvas[data-print]'), visible('.bhx-tiles canvas[data-print]'), visible('.bhx-cards canvas[data-print]'), visible('.bhx-lines canvas[data-print]')]
    const gaps = [0.06, 0.11, 0.07, 0.09, 0.06, 0.1]
    let at = 0
    const slots: { el: HTMLCanvasElement; delay: number }[] = []
    groups.forEach((group, g) => {
      group.forEach((el, i) => {
        slots.push({ el, delay: at })
        at += gaps[(i + g) % gaps.length]
      })
      at += 0.04
    })
    slots.forEach(s => (s.el.style.visibility = 'hidden'))
    intro = { t: 0, slots }
    schedule()
  }

  /** QA timings: the last frame's main-thread cost and the last full print pass, milliseconds. */
  const timing = { frame: 0, prints: 0, open: { render: 0, prints: 0 } }

  function frame(now: number) {
    raf = 0
    if (disposed) return
    const started = performance.now()
    const dt = Math.min(0.05, last ? (now - last) / 1000 : 1 / 60)
    last = now
    if (!manual) step(dt)
    updateWeightUi()
    draw()
    timing.frame = performance.now() - started
    if (busy()) schedule()
    else last = 0
  }

  const busy = () => !manual && (sel.active || heap.active || !!flight || !!intro || !!tl?.isActive() || Math.abs(shownPrice - priceTarget()) > 1)

  function schedule() {
    if (!raf && !disposed) raf = requestAnimationFrame(frame)
  }

  /* ------------------------------------------------------------ categories */

  let category: string | null = null

  function selectCategory(id: string | null) {
    if (state.view !== 'home') return
    const next = id === category ? null : id
    const flipped = () => root.querySelectorAll('.bhx-cards .bhx-card, .bhx-tiles [data-flip-id]')
    const before = Flip.getState(flipped())
    category = next
    hooks.setCategory(next)
    printSlots(true)
    if (!stage) showFallbacks()
    Flip.from(before, {
      targets: flipped(),
      duration: 0.55 * d,
      ease: 'power3.inOut',
      absolute: true,
      // Cards that stay slide to their new places; ones that go shrink where they sit.
      onEnter: els => gsap.fromTo(els, { scale: 0.9, opacity: 0 }, { scale: 1, opacity: 1, duration: 0.4 * d, delay: 0.15 * d, ease: 'power2.out' }),
      onLeave: els => gsap.to(els, { scale: 0.9, opacity: 0, duration: 0.25 * d, ease: 'power2.in' }),
    })
    const heading = q('.bhx-head h2')
    if (heading) gsap.fromTo(heading, { y: 12, opacity: 0 }, { y: 0, opacity: 1, duration: 0.35 * d, ease: 'power2.out', clearProps: 'all' })
  }

  /* ------------------------------------------------------------ open and close */

  /** Insets that place `el`'s clip on rectangle `r`. */
  function clipOnto(el: HTMLElement, r: DOMRect, radius: number) {
    const p = el.getBoundingClientRect()
    return `inset(${r.top - p.top}px ${p.right - r.right}px ${p.bottom - r.bottom}px ${r.left - p.left}px round ${radius}px)`
  }

  /**
   * Transforms that lay a panel part over its card counterpart (transform origin top left). The
   * picture stretches to the card's box; text keeps its proportions, scaled by height; the Add
   * pill shrinks to the plus button's circle by a clip on its left end.
   */
  function fitVars(part: string, from: HTMLElement, to: HTMLElement): gsap.TweenVars {
    if (part === 'art') return Flip.fit(from, to, { getVars: true, scale: true }) as gsap.TweenVars
    const a = from.getBoundingClientRect()
    const b = to.getBoundingClientRect()
    const vars: gsap.TweenVars = { x: b.left - a.left, y: b.top - a.top, scale: b.height / a.height }
    if (part === 'add') vars.clipPath = `inset(0px ${a.width - a.height}px 0px 0px round 999px)`
    return vars
  }
  const identityFor = (part: string): gsap.TweenVars => ({ x: 0, y: 0, scale: 1, scaleX: 1, scaleY: 1, ...(part === 'add' ? { clipPath: 'inset(0px 0px 0px 0px round 999px)' } : {}) })

  function setCardHidden(product: ProductId, hidden: boolean) {
    const card = cardOf(product)
    if (card) card.style.visibility = hidden ? 'hidden' : ''
  }

  function open(product: ProductId = 'mangosteen') {
    if (!content.products[product].weighed) return
    if (state.view === 'detail' && tl?.data !== 'close') return
    tl?.kill()
    const fromClose = state.view === 'detail'
    if (!fromClose) {
      const tab = q('.bhx-tabbar')
      // The tab bar is fixed, so it has no offset parent: ask whether it has a box at all.
      tabRect = tab && tab.getClientRects().length ? tab.getBoundingClientRect() : null
      state = { ...state, view: 'detail', product }
      weights = weightsFor(product)
      sel = new WeightSelector(weights.map(w => w.kg), 0, reduced)
      dropped = false
      selected = sel.selected
      const h = hero()
      heap.configure(h?.capacity ?? 20, each())
      shownPrice = priceTarget()
      state = { ...state, kg: weights[selected].kg }
      hooks.setKg(state.kg)
      const t0 = performance.now()
      hooks.setView('detail', product)
      const t1 = performance.now()
      printSlots(true)
      timing.open = { render: t1 - t0, prints: performance.now() - t1 }
      if (!stage) showFallbacks()
    }
    const panel = q('.bhx-detail')
    const card = cardOf(product)
    if (!panel || !card) return
    setCardHidden(product, true)
    live = true
    const info = q('.bhx-info')
    const bar = q('.bhx-buy-bar')
    const t = gsap.timeline({ data: 'open', onUpdate: schedule, onComplete: schedule })
    if (!fromClose) {
      t.fromTo(panel, { clipPath: clipOnto(panel, card.getBoundingClientRect(), 22) }, { clipPath: 'inset(0px 0px 0px 0px round 28px)', duration: OPEN.morph * d, ease: 'power3.inOut', clearProps: 'clipPath' }, 0)
      for (const part of SHARED) {
        const a = shared('panel', part)
        const b = shared('card', part)
        // On a phone the Add pill lives in the bar, which grows out of the tab bar instead.
        if (a && b && !(part === 'add' && tabRect)) t.fromTo(a, fitVars(part, a, b), { ...identityFor(part), duration: OPEN.morph * d, ease: 'power3.inOut', immediateRender: true }, 0)
      }
      const art = shared('panel', 'art')
      if (art) t.fromTo(art, { backgroundColor: content.products[product].tint }, { backgroundColor: TOKENS.wash, duration: OPEN.morph * d, ease: 'power2.inOut', clearProps: 'backgroundColor' }, 0)
      // The panel's own content rises in behind the shared parts once the panel has room for it.
      const own = info ? Array.from(info.querySelectorAll<HTMLElement>(':scope > .bhx-meta, .bhx-rating > :not([data-panel]), .bhx-weights, .bhx-sub, .bhx-extras, .bhx-stepper')) : []
      if (own.length) t.fromTo(own, { y: 22, opacity: 0 }, { y: 0, opacity: 1, duration: 0.45 * d, ease: 'power3.out', immediateRender: true, clearProps: 'opacity,transform' }, 0.32 * d)
      // Phone: the floating tab bar stretches into the buy bar in place.
      if (bar && tabRect) t.fromTo(bar, { clipPath: clipOnto(bar, tabRect, 999) }, { clipPath: 'inset(0px 0px 0px 0px round 999px)', duration: 0.5 * d, ease: 'power3.inOut', immediateRender: true, clearProps: 'clipPath' }, 0.05 * d)
      t.call(() => { root.dataset.covered = '' }, [], OPEN.morph * d)
    } else {
      // Reopening mid-close: carry on from wherever the close left everything.
      t.to(panel, { clipPath: 'inset(0px 0px 0px 0px round 28px)', duration: OPEN.morph * 0.7 * d, ease: 'power3.out', clearProps: 'clipPath' }, 0)
      for (const part of SHARED) {
        const a = shared('panel', part)
        if (a) t.to(a, { ...identityFor(part), duration: OPEN.morph * 0.7 * d, ease: 'power3.out' }, 0)
      }
      if (bar) t.to(bar, { clipPath: 'inset(0px 0px 0px 0px round 999px)', duration: 0.4 * d, clearProps: 'clipPath' }, 0)
    }
    t.to(pose, { lift: 1, duration: OPEN.lift * d, ease: 'power2.inOut' }, 0)
    t.to(pose, { rise: 1, duration: 0.55 * d, ease: 'back.out(1.7)' }, OPEN.rise * d)
    t.call(() => { dropped = true; heap.target = countFor(sel.kg) }, [], OPEN.drop * d)
    t.to(pose, { split: 1, duration: 0.55 * d, ease: 'power2.inOut' }, OPEN.split * d)
    tl = t
    if (manual) t.pause()
    schedule()
  }

  function close() {
    if (state.view !== 'detail' || tl?.data === 'close') return
    tl?.kill()
    if (flight) land()
    const product = state.product
    const panel = q('.bhx-detail')
    const card = cardOf(product)
    if (!panel || !card) return
    heap.target = 0
    dropped = false
    sel.mode = 'idle'
    // The page may have scrolled behind the fixed panel: bring the card back into the window so the
    // panel has somewhere visible to shrink into.
    const r = card.getBoundingClientRect()
    const floor = window.innerHeight - (window.matchMedia('(max-width: 900px)').matches ? 130 : 56)
    // On desktop the top bar stays at the top of the window, so a card under it counts as hidden.
    const ceiling = Math.max(0, q('.bhx-top')?.getBoundingClientRect().bottom ?? 0) + 8
    if (r.top < ceiling) window.scrollBy(0, r.top - ceiling - 16)
    else if (r.bottom > floor) window.scrollBy(0, r.bottom - floor)
    delete root.dataset.covered
    const t = gsap.timeline({ data: 'close', onUpdate: schedule })
    t.to(pose, { split: 0, duration: 0.25 * d, ease: 'power2.in' }, 0)
    t.to(pose, { rise: 0, duration: 0.3 * d, ease: 'back.in(1.4)' }, 0.05 * d)
    t.to(pose, { lift: 0, duration: OPEN.morph * d, ease: 'power3.inOut' }, 0.12 * d)
    t.to(panel, { clipPath: clipOnto(panel, card.getBoundingClientRect(), 22), duration: OPEN.morph * d, ease: 'power3.inOut' }, 0.12 * d)
    const bar = q('.bhx-buy-bar')
    for (const part of SHARED) {
      const a = shared('panel', part)
      const b = shared('card', part)
      if (a && b && !(part === 'add' && tabRect)) {
        // Measure from the part's untransformed box.
        const saved = a.style.transform
        a.style.transform = ''
        const vars = fitVars(part, a, b)
        a.style.transform = saved
        t.to(a, { ...vars, duration: OPEN.morph * d, ease: 'power3.inOut' }, 0.12 * d)
      }
    }
    if (bar && tabRect) t.to(bar, { clipPath: clipOnto(bar, tabRect, 999), duration: 0.45 * d, ease: 'power3.inOut' }, 0.12 * d)
    t.call(() => {
      live = false
      heap.snap(0)
      pose.lift = pose.rise = pose.split = 0
      state = { ...state, view: 'home' }
      hooks.setView('home', product)
      setCardHidden(product, false)
      // Focus returns to the card the panel came from.
      if (!document.activeElement || document.activeElement === document.body) cardOf(product)?.querySelector<HTMLElement>('.bhx-card-open')?.focus({ preventScroll: true, focusVisible: false } as FocusOptions)
      tl = null
      draw()
    })
    tl = t
    if (manual) t.pause()
    schedule()
  }

  /* ------------------------------------------------------------ basket */

  function addToBasket() {
    if (state.view !== 'detail' || flight) return
    const kg = weights[sel.selected].kg
    const line: Line = { product: state.product, kg, qty: 1 }
    const key = lineKey(line)
    const rows = () => root.querySelectorAll('.bhx-lines li, .bhx-basket [data-flip-id], .bhx-promo, .bhx-sub-row')
    const before = Flip.getState(rows())
    hooks.addLine(line)
    const row = q(`[data-line="${key}"]`)
    row?.setAttribute('data-arriving', '')
    root.querySelectorAll('.bhx-add').forEach(el => el.setAttribute('data-arriving', ''))
    printSlots(true)
    if (!stage) showFallbacks()
    Flip.from(before, {
      targets: rows(),
      duration: 0.45 * d,
      ease: 'power3.inOut',
      onEnter: els => gsap.fromTo(els, { y: -10, opacity: 0 }, { y: 0, opacity: 1, duration: 0.35 * d, ease: 'power2.out' }),
    })
    // A fruit pops off the top of the heap and flies to the new row.
    const h = hero()
    if (stage && h && heap.landed > 0) {
      const rect = artRect()!
      const shotNow = heroShot(rect)
      const top = h.fruitAt(heap.landed - 1)
      const spot = stage.project(`hero:${state.product}`, shotNow, top, h.fruitRadius)
      const one = `one:${state.product}`
      if (spot) {
        // The single fruit's framing sphere is a little larger than the fruit itself.
        const k = state.product === 'mangosteen' ? 1.25 : 1
        flight = { id: one, t: 0, line: key, from: { x: spot.x, y: spot.y, p: spot.d * k, f: shotNow.f, yaw: shotNow.yaw, elevation: shotNow.elevation } }
      }
    }
    if (!flight || manual) {
      if (!flight) land()
    }
    schedule()
  }

  function land() {
    flight = null
    root.querySelectorAll('[data-arriving]').forEach(el => el.removeAttribute('data-arriving'))
    const pill = Array.from(root.querySelectorAll<HTMLElement>('.bhx-add')).find(el => el.offsetParent)
    if (pill) gsap.fromTo(pill, { scale: 0.96 }, { scale: 1, duration: 0.35 * d, ease: 'back.out(3)', clearProps: 'transform' })
    draw()
  }

  function checkout() {
    if (state.view !== 'home') return
    const basket = q('.bhx-basket')
    if (!basket || !basket.offsetParent) return
    const parts = () => [basket, ...Array.from(basket.querySelectorAll('[data-flip-id], .bhx-lines, .bhx-promo, .bhx-sub-row, .bhx-steps, .bhx-order-note'))]
    const before = Flip.getState(parts())
    hooks.setOrder(true)
    Flip.from(before, {
      targets: parts(),
      duration: 0.55 * d,
      ease: 'power3.inOut',
      nested: true,
      onEnter: els => gsap.fromTo(els, { y: 14, opacity: 0 }, { y: 0, opacity: 1, duration: 0.4 * d, delay: 0.2 * d, ease: 'power2.out' }),
      onLeave: els => gsap.to(els, { scale: 0.96, opacity: 0, duration: 0.2 * d }),
    })
    const steps = root.querySelectorAll('.bhx-step')
    gsap.fromTo(steps, { '--fill': 0 }, { '--fill': 1, duration: 0.35 * d, stagger: 0.18 * d, delay: 0.45 * d, ease: 'power2.out' })
  }

  /* ------------------------------------------------------------ input */

  let pointer: { id: number; x: number; moved: boolean } | null = null
  const pitch = () => {
    const cards = root.querySelectorAll<HTMLElement>('.bhx-weight')
    return cards.length > 1 ? cards[1].getBoundingClientRect().left - cards[0].getBoundingClientRect().left : 100
  }
  const onDown = (e: PointerEvent) => {
    const group = (e.target as Element).closest('.bhx-weights')
    if (!group || state.view !== 'detail' || e.button !== 0) return
    e.preventDefault()
    ;(group as HTMLElement).setPointerCapture(e.pointerId)
    pointer = { id: e.pointerId, x: e.clientX, moved: false }
    sel.grab(e.clientX, e.timeStamp)
    schedule()
  }
  const onMove = (e: PointerEvent) => {
    if (!pointer || e.pointerId !== pointer.id) return
    if (Math.abs(e.clientX - pointer.x) > 6) pointer.moved = true
    if (pointer.moved) sel.drag(e.clientX, pitch(), e.timeStamp)
    schedule()
  }
  const onUp = (e: PointerEvent) => {
    if (!pointer || e.pointerId !== pointer.id) return
    const moved = pointer.moved
    pointer = null
    if (moved) sel.release(pitch(), e.timeStamp)
    else {
      const card = (document.elementFromPoint(e.clientX, e.clientY) as Element | null)?.closest('.bhx-weight')
      const cards = Array.from(root.querySelectorAll('.bhx-weight'))
      sel.mode = 'idle'
      sel.springTo(card ? cards.indexOf(card) : sel.selected)
    }
    schedule()
  }
  const onKey = (e: KeyboardEvent) => {
    if (state.view !== 'detail') return
    if (e.key === 'Escape') close()
    const inGroup = (e.target as Element | null)?.closest?.('.bhx-weights')
    if (inGroup && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
      e.preventDefault()
      sel.springTo(sel.selected + (e.key === 'ArrowRight' ? 1 : -1))
      ;(root.querySelectorAll<HTMLElement>('.bhx-weight')[sel.target])?.focus()
      schedule()
    }
  }
  const onClick = (e: MouseEvent) => {
    const target = e.target as Element
    const action = target.closest<HTMLElement>('[data-open], [data-close], [data-category], [data-add], [data-checkout]')
    if (!action) return
    if (action.dataset.open) open(action.dataset.open as ProductId)
    else if (action.hasAttribute('data-close')) close()
    else if (action.dataset.category) selectCategory(action.dataset.category)
    else if (action.hasAttribute('data-add')) addToBasket()
    else if (action.hasAttribute('data-checkout')) checkout()
  }
  root.addEventListener('pointerdown', onDown)
  root.addEventListener('pointermove', onMove)
  root.addEventListener('pointerup', onUp)
  root.addEventListener('pointercancel', onUp)
  root.addEventListener('click', onClick)
  window.addEventListener('keydown', onKey)

  /* ------------------------------------------------------------ layout and lifecycle */

  function layout() {
    if (stage) {
      const started = performance.now()
      stage.layout({ w: window.innerWidth, h: window.innerHeight })
      printSlots()
      timing.prints = performance.now() - started
    }
    updateWeightUi()
    draw()
  }

  const ready = (async () => {
    await document.fonts.ready
    await Promise.all(['700 16px "Baloo 2"', '800 16px "Baloo 2"', '600 16px "Nunito"', '700 16px "Nunito"'].map(f => document.fonts.load(f)))
    if (disposed) return
    heroes.forEach(h => h.redrawDial())
    warmUp()
    if (state.view === 'detail') {
      heap.configure(hero()?.capacity ?? 20, each())
      heap.snap(countFor(state.kg))
    }
    shownPrice = priceTarget()
    layout()
    if (!stage) showFallbacks()
    root.dataset.loaded = ''
    if (options.intro ?? true) playIntro()
  })()

  const onResize = () => layout()
  window.addEventListener('resize', onResize)
  window.addEventListener('scroll', schedule, { passive: true })

  const api: ShopApi = {
    ready,
    selectCategory,
    open,
    close,
    pickWeight(index) {
      sel.springTo(index)
      schedule()
    },
    weight: {
      grab() {
        sel.grab(0, performance.now())
        schedule()
      },
      drag(cards) {
        sel.drag(cards, 1, performance.now())
        schedule()
      },
      release(velocityCards = 0) {
        sel.mode = 'idle'
        sel.springTo(Math.round(Math.min(weights.length - 1, Math.max(0, sel.pos + velocityCards * 0.12))), velocityCards)
        schedule()
      },
    },
    addToBasket,
    checkout,
    intro: playIntro,
    press(selector) {
      const el = Array.from(root.querySelectorAll<HTMLElement>(selector)).find(e => e.getClientRects().length)
      if (el) gsap.fromTo(el, { scale: 1 }, { scale: 0.95, duration: 0.09 * d, yoyo: true, repeat: 1, ease: 'power2.out', clearProps: 'transform' })
    },
    state: () => ({ ...state, opening: !!tl?.isActive(), fruit: heap.landed, needle: heap.angle, flying: !!flight, intro: !!intro }),
  }

  /**
   * Draws each diorama once in full (scale up, fruit on the pan, halves open) into a corner that is
   * cleared at once, so its shaders compile and its dial texture uploads at load. Otherwise the
   * scale's first appearance in an open stalls a frame for about 140 ms.
   */
  function warmUp() {
    if (!stage) return
    const full = Array.from({ length: 20 }, () => ({ y: 0, s: 1, squash: 0 }))
    const corner = { x: 0, y: 0, w: 64, h: 64 }
    stage.layout({ w: window.innerWidth, h: window.innerHeight })
    heroes.forEach((h, id) => {
      h.setPose({ lift: 1, rise: 1, split: 1 })
      h.setHeap(full.slice(0, h.capacity))
      stage!.draw(`hero:${id}`, shotFor(corner, VIEWS.hero), corner, 'transparent')
      h.setPose({ lift: 0, rise: 0, split: 0 })
      h.setHeap([])
    })
    for (const id of weighed) stage.draw(`one:${id}`, shotFor(corner, VIEWS.thumb), corner, 'transparent')
    applyHero()
    stage.clear()
  }

  /** Without WebGL every print slot shows a still of its subject, and the scale view a still of its diorama. */
  function showFallbacks() {
    root.querySelectorAll<HTMLCanvasElement>('canvas[data-print]').forEach(slot => {
      const url = fallbackUrl(slot.dataset.print!)
      if (url) slot.style.backgroundImage = `url("${url}")`
    })
    const art = shared('panel', 'art')
    const still = fallbackUrl(`detail:${state.product}`)
    if (art && still) art.style.backgroundImage = `url("${still}")`
  }

  /** QA: drives time by hand so frames can be frozen at exact moments. */
  const debug = {
    timing,
    pose,
    heap,
    get sel() {
      return sel
    },
    /** Renders the no-WebGL stills: every print subject, and each fruit's scale view at its first weight. */
    fallbacks() {
      if (!stage) return {}
      const out: Record<string, string> = {}
      const still = (id: string, view: View, w: number, h: number, name = id) => {
        stage!.layout({ w: Math.max(w, innerWidth), h: Math.max(h, innerHeight) })
        out[name.replace(':', '-')] = stage!.print(id, view, w, h, 'transparent').toDataURL('image/webp', 0.82)
      }
      for (const id of Object.keys(PRODUCE) as ProductId[]) {
        still(`bare:${id}`, VIEWS.tile, 360, 270)
        still(`one:${id}`, VIEWS.thumb, 160, 160)
        const h = heroes.get(id)
        if (h) {
          h.setPose({ lift: 0, rise: 0, split: 0 })
          h.setHeap([])
          still(`hero:${id}`, VIEWS.card, 360, 270)
          const w = weightsFor(id)[0]
          const pile = new Heap(true)
          pile.configure(h.capacity, content.products[id].weighed!.each)
          pile.snap(w.count)
          h.setPose({ lift: 1, rise: 1, split: 1 })
          h.setHeap(pile.pose())
          h.setDial(pile.angle, pile.dip)
          still(`hero:${id}`, VIEWS.hero, 560, 640, `detail:${id}`)
        } else still(`tray:${id}`, VIEWS.card, 360, 270)
      }
      applyHero()
      layout()
      return out
    },
    manual(on: boolean) {
      manual = on
      if (on) tl?.pause()
      else {
        tl?.resume()
        last = 0
        schedule()
      }
    },
    /** Advances the timeline and the springs by `seconds` in fixed steps, then draws. */
    advance(seconds: number) {
      const h = 1 / 240
      for (let t = 0; t < seconds - 1e-9; t += h) {
        if (tl) tl.time(tl.time() + h)
        step(h)
      }
      updateWeightUi()
      draw()
    },
  }

  return {
    api,
    debug,
    refresh() {
      layout()
    },
    dispose() {
      disposed = true
      tl?.kill()
      cancelAnimationFrame(raf)
      root.removeEventListener('pointerdown', onDown)
      root.removeEventListener('pointermove', onMove)
      root.removeEventListener('pointerup', onUp)
      root.removeEventListener('pointercancel', onUp)
      root.removeEventListener('click', onClick)
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('resize', onResize)
      window.removeEventListener('scroll', schedule)
      stage?.dispose()
    },
  }
}

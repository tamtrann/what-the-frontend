import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react'
import gsap from 'gsap'
import { Flip } from 'gsap/Flip'
import { CustomEase } from 'gsap/CustomEase'
import { CustomWiggle } from 'gsap/CustomWiggle'
import '@fontsource-variable/unbounded'
import '@fontsource-variable/instrument-sans'
import './page.css'
import { ACCOUNT, CONTENT, GIFTS, WRAPPED } from './content'
import { GlobeScene, type Layers, type Rig, type View } from './scene'
import { caretProgress } from './caret'
import { THEME } from './theme'

gsap.registerPlugin(Flip, CustomEase, CustomWiggle)
// One wiggle family for everything that says "no": the globe's rock, the head shake and the field shake.
CustomWiggle.create('nlNo', { wiggles: 4, type: 'easeOut' })

/** idle and error take input; checking waits; signed lights the button; success shows the Welcome panel. */
export type Phase = 'idle' | 'checking' | 'error' | 'signed' | 'success'

export type GlobeApi = {
  ready: Promise<void>
  /** Jumps straight to a state, without animation. */
  snap(state: {
    phase?: Phase; view?: Partial<View>; rig?: Partial<Rig>; email?: string; password?: string; shown?: boolean
    keyboard?: { height: number } | false
    /** Focuses a field (null blurs), with the caret at this index (default: the end). */
    focus?: 'email' | 'password' | null; caret?: number
    /** Decoration layers to show or hide (all on by default). */
    layers?: Partial<Layers>
  }): void
  /** Submits the form as the Sign in button does. */
  submit(): void
  state(): { phase: Phase; view: View; rig: Rig }
  /** Screen position of the snowman's head, for checks. */
  head(): { x: number; y: number } | null
  /** Draw calls and triangles of the last frame. */
  stats(): ReturnType<GlobeScene['stats']>
}

type Props = {
  onReady?: (api: GlobeApi) => void
  /** Overrides the canvas pixel ratio, for example 2 in a Studio recording. */
  pixelRatio?: number
}

/** Caret across the field maps to this head yaw range (degrees from rest). */
const YAW_RANGE = 32
/** Pitch while reading each field (positive looks down). */
const PITCH = { email: 4, password: 9 }
/** How far the desktop camera leans in on the snowman while the form has focus (0 opening, 1 close-up). */
const ATTEND = 0.5
/** On the reveal the snowman turns to face the camera. */
const FACE_CAMERA = { yaw: -20, pitch: -3 }

function Lantern() {
  return <svg className="nl-mark" viewBox="0 0 24 24" aria-hidden="true">
    <path d="M9 3h6M12 3v2" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    <path d="M7.5 8.5 9 5h6l1.5 3.5v9L15 21H9l-1.5-3.5z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
    <path d="M12 10.2c1.3 1.4 1.8 2.5 1.8 3.4a1.8 1.8 0 0 1-3.6 0c0-.9.5-2 1.8-3.4z" fill="currentColor" />
  </svg>
}

export default function SignInToTheSnowGlobe({ onReady, pixelRatio }: Props) {
  const root = useRef<HTMLElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const card = useRef<HTMLDivElement>(null)
  const emailRef = useRef<HTMLInputElement>(null)
  const passwordRef = useRef<HTMLInputElement>(null)
  const passwordField = useRef<HTMLLabelElement>(null)
  const formRef = useRef<HTMLFormElement>(null)
  const sceneRef = useRef<GlobeScene | null>(null)
  const [phase, setPhaseState] = useState<Phase>('idle')
  const phaseRef = useRef<Phase>('idle')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [shown, setShown] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const focused = useRef<'email' | 'password' | null>(null)
  const shownRef = useRef(false)
  const flipState = useRef<Flip.FlipState | null>(null)
  const sequence = useRef<gsap.core.Timeline | null>(null)
  const reduced = useRef(false)
  const [keyboard, setKeyboardState] = useState(false)
  const keyboardRef = useRef(false)
  shownRef.current = shown

  /**
   * Phone keyboard: the page shrinks to the visible area, the card keeps only the fields above the keyboard,
   * and the camera closes in on the snowman's head so his reaction stays readable in the band that is left.
   * height is the visual viewport's height, or null when the keyboard closes.
   */
  function setKeyboard(height: number | null) {
    const scene = sceneRef.current
    const el = root.current
    if (!scene || !el) return
    const open = height !== null && scene.layout === 'phone'
    el.style.height = open ? `${height}px` : ''
    if (open === keyboardRef.current) return
    keyboardRef.current = open
    setKeyboardState(open)
    gsap.to(scene.view, { close: open ? 1 : 0, duration: reduced.current ? 0 : 0.35, ease: 'power2.out', overwrite: 'auto', onUpdate: () => scene.setView({}) })
  }

  useEffect(() => {
    const vv = window.visualViewport
    if (!vv) return
    const change = () => {
      const typing = document.activeElement instanceof HTMLInputElement && !!root.current?.contains(document.activeElement)
      setKeyboard(typing && vv.height < window.innerHeight * 0.75 ? vv.height : null)
    }
    vv.addEventListener('resize', change)
    return () => vv.removeEventListener('resize', change)
  }, [])

  function setPhase(next: Phase) {
    phaseRef.current = next
    setPhaseState(next)
  }

  /** Switches between the form and the Welcome panel with an in-place morph of the shared parts. */
  function morph(next: Phase) {
    flipState.current = Flip.getState([card.current!, ...card.current!.querySelectorAll('[data-flip-id]')])
    setPhase(next)
  }

  useLayoutEffect(() => {
    const state = flipState.current
    if (!state || !card.current) return
    flipState.current = null
    const entering = card.current.querySelectorAll('[data-enter]')
    Flip.from(state, {
      targets: [card.current, ...card.current.querySelectorAll('[data-flip-id]')],
      duration: reduced.current ? 0 : 0.6,
      ease: 'power3.out',
      nested: true,
      scale: false,
    })
    if (!reduced.current) {
      gsap.fromTo(entering, { opacity: 0, y: 8 }, { opacity: 1, y: 0, duration: 0.35, ease: 'power2.out', stagger: 0.05, delay: 0.06, clearProps: 'transform,opacity' })
      gsap.fromTo(card.current.querySelector('.nl-heading'), { opacity: 0, y: 6 }, { opacity: 1, y: 0, duration: 0.3, ease: 'power3.out', clearProps: 'transform,opacity' })
    }
  }, [phase])

  // Scene, render loop, the head's aim and size.
  useLayoutEffect(() => {
    reduced.current = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const scene = new GlobeScene(canvas.current!, pixelRatio)
    sceneRef.current = scene
    if (reduced.current) scene.setAim({ zeta: 1 })
    let frame = 0
    const start = performance.now()
    const tick = () => {
      aimHead(scene)
      scene.render((performance.now() - start) / 1000)
      frame = requestAnimationFrame(tick)
    }
    const measure = () => {
      const el = root.current!
      scene.setSize(el.clientWidth, el.clientHeight)
      const box = card.current?.getBoundingClientRect()
      const host = el.getBoundingClientRect()
      if (!box) return
      if (scene.layout === 'desktop') scene.setInsets({ left: 0, right: host.right - box.left + 24, top: 72, bottom: 40 })
      else scene.setInsets({ left: 0, right: 0, top: 56, bottom: host.bottom - box.top + 8 })
    }
    const observer = new ResizeObserver(measure)
    observer.observe(root.current!)
    if (card.current) observer.observe(card.current)
    measure()
    scene.ready.then(() => {
      setLoaded(true)
      tick()
    })
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
      sequence.current?.kill()
      scene.dispose()
      sceneRef.current = null
    }
  }, [pixelRatio])

  /** Every frame: the head follows the caret of the focused field, or faces out when nothing is focused. */
  function aimHead(scene: GlobeScene) {
    const p = phaseRef.current
    if (p === 'signed' || p === 'success') return
    const field = focused.current
    const input = field === 'email' ? emailRef.current : field === 'password' ? passwordRef.current : null
    if (input && (field === 'email' || shownRef.current)) {
      const t = caretProgress(input)
      scene.setAim({ yaw: -YAW_RANGE + 2 * YAW_RANGE * t, pitch: PITCH[field!], omega: 14 })
    } else if (field === 'password') {
      scene.setAim({ yaw: 0, pitch: PITCH.password, omega: 14 })
    } else {
      scene.setAim({ yaw: 0, pitch: 0, omega: 8 })
    }
  }

  // One tweened object for the hat and the peek, so a new tween overwrites the running one (spamming Show
  // or tabbing back mid-drop always ends on the latest request).
  const rigProxy = useRef({ hat: 0, peek: 0 })
  const rigTo = (vars: Partial<{ hat: number; peek: number }>, duration: number, ease = 'power2.out') => {
    const scene = sceneRef.current
    if (!scene) return
    const proxy = rigProxy.current
    gsap.to(proxy, { ...vars, duration: reduced.current ? Math.min(duration, 0.15) : duration, ease, overwrite: 'auto', onUpdate: () => scene.setRig({ hat: proxy.hat, peek: proxy.peek }) })
  }

  /**
   * Desktop: while the form has focus the camera leans in on the snowman, so his reactions read even in
   * the small page take at the top of a Short; it eases back out when the form loses focus. Phones use the
   * keyboard's close-up instead. Moving between fields keeps the lean (blur and focus fire together, and
   * the focus tween overwrites the blur's).
   */
  function attend(on: boolean) {
    const scene = sceneRef.current
    if (!scene || scene.layout !== 'desktop' || keyboardRef.current) return
    if (on && (phaseRef.current === 'signed' || phaseRef.current === 'success')) return
    gsap.to(scene.view, { close: on ? ATTEND : 0, duration: reduced.current ? 0 : on ? 0.8 : 0.7, ease: 'power2.inOut', overwrite: 'auto', onUpdate: () => scene.setView({}) })
  }

  // Hat and peek follow the password field: the hat drops over his eyes on focus; Show lifts one side.
  function onFocus(field: 'email' | 'password') {
    focused.current = field
    attend(true)
    if (field === 'password') rigTo({ hat: 1 }, 0.45, 'back.out(1.8)')
    else rigTo({ hat: 0, peek: 0 }, 0.35)
    if (field === 'password' && shownRef.current) rigTo({ peek: 1 }, 0.3)
  }
  function onBlur(field: 'email' | 'password') {
    if (focused.current !== field) return
    focused.current = null
    attend(false)
    if (field === 'password') rigTo({ hat: 0, peek: 0 }, 0.35)
  }
  function toggleShown() {
    const next = !shown
    setShown(next)
    shownRef.current = next
    if (focused.current === 'password' || document.activeElement === passwordRef.current) rigTo({ peek: next ? 1 : 0 }, next ? 0.3 : 0.25)
    passwordRef.current?.focus()
  }
  function onType(setter: (v: string) => void, value: string) {
    setter(value)
    sceneRef.current?.nod(reduced.current ? 0 : 40)
    if (phaseRef.current === 'error') setPhase('idle')
  }

  useEffect(() => {
    const scene = sceneRef.current
    if (!scene || !onReady) return
    onReady({
      ready: scene.ready,
      snap(state) {
        sequence.current?.kill()
        gsap.killTweensOf([scene.view, rigProxy.current])
        if (state.rig?.hat !== undefined) rigProxy.current.hat = state.rig.hat
        if (state.rig?.peek !== undefined) rigProxy.current.peek = state.rig.peek
        if (state.phase) setPhase(state.phase)
        if (state.email !== undefined) setEmail(state.email)
        if (state.password !== undefined) setPassword(state.password)
        if (state.shown !== undefined) { setShown(state.shown); shownRef.current = state.shown }
        if (state.view) {
          scene.setView(state.view)
          setCss(scene.view)
        }
        if (state.rig) scene.setRig(state.rig)
        if (state.layers) scene.setLayers(state.layers)
        if (state.keyboard !== undefined) setKeyboard(state.keyboard ? state.keyboard.height : null)
        if (state.focus !== undefined) {
          // Focus at once (the hat and peek tweens start inside the caller's settle), then place the caret
          // once React has applied the values above.
          ;(document.activeElement as HTMLElement | null)?.blur()
          // A document without window focus (a background iframe) moves focus without firing focus events,
          // so the reactions are applied directly when they did not run.
          if (focused.current) onBlur(focused.current)
          const input = state.focus === 'email' ? emailRef.current : state.focus === 'password' ? passwordRef.current : null
          if (input) {
            input.focus()
            if (focused.current !== state.focus) onFocus(state.focus as 'email' | 'password')
            requestAnimationFrame(() => {
              const at = state.caret ?? input.value.length
              input.setSelectionRange(at, at)
            })
          }
        }
      },
      submit: () => formRef.current?.requestSubmit(),
      state: () => ({ phase: phaseRef.current, view: { ...scene.view }, rig: { ...scene.rig } }),
      head: () => scene.headOnScreen(),
      stats: () => scene.stats(),
    })
  }, [onReady])

  /** The page follows the scene: twilight on the CSS backdrop, the door's warm light on the card's edge. */
  function setCss(v: View) {
    root.current?.style.setProperty('--nl-twilight', String(Math.min(1, Math.max(0, v.twilight))))
    root.current?.style.setProperty('--nl-door', String(Math.min(1, Math.max(0, v.door))))
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    const scene = sceneRef.current
    if (!scene || phase === 'checking' || phase === 'signed' || phase === 'success') return
    // Close the phone keyboard during the check, so the push plays in the restored layout. On desktop the
    // field keeps focus, so the camera stays leaned in on the snowman for a wrong password.
    if (scene.layout === 'phone') (document.activeElement as HTMLElement | null)?.blur()
    setPhase('checking')
    const ok = email.trim().toLowerCase() === ACCOUNT.email && password === ACCOUNT.password
    // The same wait either way, so the outcome cannot be guessed.
    gsap.delayedCall(0.45, ok ? () => success(scene) : () => fail(scene))
  }

  function fail(scene: GlobeScene) {
    setPhase('error')
    const v = scene.view
    if (!reduced.current) {
      gsap.fromTo(v, { rock: 0 }, { rock: 6, duration: 0.7, ease: 'nlNo', onUpdate: () => scene.setView({}) })
      gsap.timeline({ onUpdate: () => scene.setView({}) })
        .to(v, { swirl: 1, duration: 0.12, ease: 'power1.out' })
        .to(v, { swirl: 0, duration: 2.0, ease: 'power2.out' })
      gsap.fromTo(passwordField.current, { x: 0 }, { x: 8, duration: 0.4, ease: 'nlNo', clearProps: 'transform' })
    }
    const rig = { shake: 0 }
    gsap.to(rig, { shake: 16, duration: reduced.current ? 0.3 : 0.55, delay: 0.05, ease: reduced.current ? 'sine.inOut' : 'nlNo', onUpdate: () => scene.setRig({ shake: rig.shake }), onComplete: () => scene.setRig({ shake: 0 }) })
    gsap.delayedCall(0.05, () => {
      passwordRef.current?.focus()
      passwordRef.current?.select()
    })
  }

  function success(scene: GlobeScene) {
    setPhase('signed')
    // Leaving the field lifts the hat and eases the camera's lean back out, under the lights.
    ;(document.activeElement as HTMLElement | null)?.blur()
    focused.current = null
    // Tween the scene's own view, so a swirl still decaying from a wrong try keeps decaying underneath.
    const v = scene.view
    const update = () => { scene.setView({}); setCss(v) }
    const tl = gsap.timeline({ onUpdate: update })
    // Lights lead: the tree's wave bottom to top, the windows with it, the star at the end of the wave.
    tl.to(v, { bulbs: 1, duration: 0.7, ease: 'none' }, 0)
      .to(v, { lit: 1, duration: 0.6, ease: 'power1.out' }, 0.1)
      .fromTo(v, { star: 0 }, { star: 1, duration: 0.35, ease: 'back.out(3)' }, 0.6)
      .to(v, { eave: 1, duration: 0.6, ease: 'none' }, 0.15)
      .to(v, { garland: 1, duration: 1.0, ease: 'none' }, 0.3)
      .to(v, { twilight: 1, duration: 1.2, ease: 'sine.inOut' }, 0)
      .fromTo(v, { sparkle: 0 }, { sparkle: 1, duration: 1.3, ease: 'none' }, 2.6)
      .to(v, { settle: 1, duration: 1.4, ease: 'power2.out' }, 0)
      // Then the camera comes in to the glass, and the door opens as it settles.
      .to(v, { push: 1, duration: 1.8, ease: 'power3.inOut' }, 0.9)
      .to(v, { door: 1, duration: 0.9, ease: 'back.out(1.1)' }, 2.5)
      .call(() => scene.setAim({ ...FACE_CAMERA, omega: 10 }), [], 2.1)
      .call(() => morph('success'), [], 2.6)
    const rig = { wave: 0, swing: 0 }
    const wave = gsap.timeline({ onUpdate: () => scene.setRig({ wave: rig.wave, swing: rig.swing }) })
      .to(rig, { wave: 1, duration: 0.3, ease: 'power2.out' })
      .fromTo(rig, { swing: -14 }, { swing: 14, duration: 0.24, repeat: 4, yoyo: true, ease: 'sine.inOut' })
      .to(rig, { swing: 0, duration: 0.2 })
    tl.add(wave, 2.6)
    sequence.current = tl
    if (reduced.current) tl.progress(1)
  }

  function signOut() {
    const scene = sceneRef.current
    if (!scene) return
    sequence.current?.kill()
    morph('idle')
    setPassword('')
    setShown(false)
    shownRef.current = false
    const v = scene.view
    const rig = { wave: scene.rig.wave }
    gsap.to(rig, { wave: 0, duration: 0.3, onUpdate: () => scene.setRig({ wave: rig.wave, swing: 0 }) })
    sequence.current = gsap.timeline({ onUpdate: () => { scene.setView({}); setCss(v) } })
      .to(v, { door: 0, duration: 0.4, ease: 'power2.in' }, 0)
      .to(v, { push: 0, duration: 1.2, ease: 'power3.inOut' }, 0.15)
      .to(v, { lit: 0, bulbs: 0, star: 0, twilight: 0, settle: 0, eave: 0, garland: 0, duration: 0.8, ease: 'power1.inOut' }, 0.3)
      .set(v, { sparkle: 0 }, 0)
    if (reduced.current) sequence.current.progress(1)
  }

  function fillDemo() {
    setEmail(ACCOUNT.email)
    setPassword(ACCOUNT.password)
    if (phaseRef.current === 'error') setPhase('idle')
  }

  const welcome = phase === 'success'

  return <main ref={root} className="nl-page" style={{ '--nl-snow': THEME.page, '--nl-dusk': THEME.dusk } as CSSProperties} data-phase={phase} data-loaded={loaded || undefined} data-keyboard={keyboard || undefined}>
    <canvas ref={canvas} className="nl-canvas" aria-hidden="true" />
    <header className="nl-top">
      <span className="nl-brand"><Lantern />{CONTENT.brand}</span>
      <a className="nl-help" href="#help">{CONTENT.help}</a>
    </header>

    <div ref={card} className="nl-card" data-flip-id="card" data-welcome={welcome || undefined}>
      {welcome
        ? <section className="nl-welcome" aria-live="polite">
          <h1 className="nl-heading">{CONTENT.welcome} <span className="nl-name">{ACCOUNT.name}</span></h1>
          <p className="nl-chip" data-enter>{ACCOUNT.email}</p>
          <ul className="nl-gifts">
            {GIFTS.map(g => <li key={g.to} data-enter>
              <span className="nl-gift-to">{g.to}</span>
              <span className="nl-gift-what">{g.what}</span>
              <span className="nl-gift-status" data-done={g.status === 'Wrapped' || undefined}>{g.status}</span>
            </li>)}
          </ul>
          <div data-enter>
            <div className="nl-progress" role="img" aria-label={`${WRAPPED.done} of ${WRAPPED.total} ${CONTENT.progress}`}>
              <span style={{ width: `${(WRAPPED.done / WRAPPED.total) * 100}%` }} />
            </div>
            <p className="nl-progress-label">{WRAPPED.done} of {WRAPPED.total} {CONTENT.progress}</p>
          </div>
          <button className="nl-button" type="button" data-flip-id="cta" data-gold>{CONTENT.open}</button>
          <button className="nl-link" type="button" onClick={signOut}>{CONTENT.signOut}</button>
        </section>
        : <form ref={formRef} className="nl-form" onSubmit={submit} noValidate>
          <h1 className="nl-heading">{CONTENT.heading}</h1>
          <p className="nl-lede">{CONTENT.lede}</p>
          <label className="nl-field">
            <span>{CONTENT.email}</span>
            <input ref={emailRef} type="text" inputMode="email" autoComplete="username" autoCapitalize="none" spellCheck={false}
              value={email} onChange={e => onType(setEmail, e.target.value)} placeholder="you@example.com"
              onFocus={() => onFocus('email')} onBlur={() => onBlur('email')} />
          </label>
          <label ref={passwordField} className="nl-field" data-error={phase === 'error' || undefined}>
            <span>{CONTENT.password}</span>
            <span className="nl-password">
              <input ref={passwordRef} type={shown ? 'text' : 'password'} autoComplete="current-password" value={password}
                onChange={e => onType(setPassword, e.target.value)} onFocus={() => onFocus('password')} onBlur={() => onBlur('password')} />
              <button type="button" className="nl-show" onMouseDown={e => e.preventDefault()} onClick={toggleShown} aria-pressed={shown}>
                {shown ? CONTENT.hide : CONTENT.show}
              </button>
            </span>
          </label>
          {phase === 'error' && <p className="nl-error" role="alert">{CONTENT.error}</p>}
          <div className="nl-row">
            <label className="nl-check"><input type="checkbox" defaultChecked /> {CONTENT.remember}</label>
            <a href="#forgot">{CONTENT.forgot}</a>
          </div>
          <button className="nl-button" type="submit" data-flip-id="cta" data-gold={phase === 'signed' || undefined} disabled={phase === 'checking' || phase === 'signed'}>
            {phase === 'checking' ? CONTENT.checking : phase === 'signed' ? CONTENT.signedIn : CONTENT.submit}
          </button>
          <button className="nl-link" type="button" onClick={fillDemo}>{CONTENT.demo}</button>
        </form>}
    </div>

    <p className="nl-credit">{CONTENT.credit}</p>
  </main>
}

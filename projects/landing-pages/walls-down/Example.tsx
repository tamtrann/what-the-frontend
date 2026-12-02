import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { gsap } from 'gsap'
import '@fontsource/be-vietnam-pro/500.css'
import '@fontsource/be-vietnam-pro/600.css'
import '@fontsource/be-vietnam-pro/700.css'
import '@fontsource/be-vietnam-pro/800.css'
import './page.css'
import { CONTENT, formatMoney, priceOf, type Content, type Floor, type NeedId } from './content'
import { createHome, type HomeApi, type HomeState } from './app'
import { Icon, type IconName } from './icons'

export type { HomeApi } from './app'

type Props = {
  content?: Content
  onReady?: (api: HomeApi) => void
  /** Overrides the canvas pixel ratio, for example 2 in a Studio recording. */
  pixelRatio?: number
  /** Plays the opening once the page is ready; Studio turns it off and plays it in the take. */
  intro?: boolean
}

const NEED_ICON: Record<NeedId, IconName> = { bed: 'bed', kitchen: 'kitchen', wifi: 'wifi', desk: 'desk', pool: 'pool' }

/** Reduced motion turns every page tween into a near cut; `?reduce` forces it for QA. */
const motionScale = () => (new URLSearchParams(location.search).has('reduce') || matchMedia('(prefers-reduced-motion: reduce)').matches ? 0.01 : 1)

/** Arrow keys move the choice in a radio group, and focus follows it. */
function radioKeys(e: React.KeyboardEvent<HTMLElement>) {
  const delta = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0
  if (!delta) return
  e.preventDefault()
  e.stopPropagation()
  const items = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]')]
  const i = items.findIndex(b => b.getAttribute('aria-checked') === 'true')
  const next = items[(i + delta + items.length) % items.length]
  next.click()
  next.focus()
}

/** A label that rolls in from below when it changes; its button eases to its new width. */
function Roll({ text }: { text: string }) {
  const span = useRef<HTMLSpanElement>(null)
  const last = useRef<{ text: string; width: number } | null>(null)
  useLayoutEffect(() => {
    const el = span.current
    const button = el?.closest<HTMLElement>('button')
    if (!el || !button) return
    const width = button.offsetWidth
    const was = last.current
    last.current = { text, width }
    if (!was || was.text === text) return
    const k = motionScale()
    gsap.fromTo(el, { yPercent: 70, opacity: 0 }, { yPercent: 0, opacity: 1, duration: 0.32 * k, ease: 'power3.out', clearProps: 'transform,opacity' })
    if (Math.abs(was.width - width) > 1) gsap.fromTo(button, { width: was.width }, { width, duration: 0.35 * k, ease: 'power3.inOut', clearProps: 'width' })
  }, [text])
  return <span ref={span} className="wd-roll">{text}</span>
}

/** The page's first state, which QA can set from the address: ?walls=down&floor=ground&room=main&corner=1&in=11&out=14&booked. */
function initialState(c: Content): HomeState {
  const q = new URLSearchParams(location.search)
  const room = c.rooms.find(r => r.id === q.get('room'))?.id ?? null
  const met = (q.get('met') === 'all' ? c.needs.map(n => n.id) : (q.get('met') ?? '').split(',')).filter((id): id is NeedId => c.needs.some(n => n.id === id))
  const day = (k: string) => (q.has(k) ? Number(q.get(k)) : null)
  return {
    walls: q.get('walls') === 'down' ? 'down' : 'up',
    floor: q.get('floor') === 'ground' ? 'ground' : 'upper',
    room,
    corner: Number(q.get('corner') ?? 0) % 4,
    checkIn: day('in'),
    checkOut: day('out'),
    met,
    booked: q.has('booked') && q.has('in') && q.has('out'),
  }
}

/** A number that rolls to each new value. */
function useRoll(value: number, duration = 0.6) {
  const [shown, setShown] = useState(value)
  const current = useRef(value)
  useEffect(() => {
    const box = { v: current.current }
    const tween = gsap.to(box, { v: value, duration: duration * motionScale(), ease: 'power2.out', onUpdate: () => { current.current = box.v; setShown(box.v) } })
    return () => { tween.kill() }
  }, [value, duration])
  return shown
}

export default function WallsDown({ content = CONTENT, onReady, pixelRatio, intro = true }: Props) {
  const c = content
  const root = useRef<HTMLElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const ready = useRef(onReady)
  ready.current = onReady
  const [state, setState] = useState<HomeState>(() => initialState(content))
  const first = useRef(state)
  const ctl = useRef<ReturnType<typeof createHome> | null>(null)

  useEffect(() => {
    if (!root.current || !canvas.current) return
    const created = createHome(root.current, canvas.current, first.current, { setState: next => flushSync(() => setState(next)) }, content, { pixelRatio, intro })
    ctl.current = created
    let alive = true
    void created.api.ready.then(() => { if (alive) ready.current?.(created.api) })
    ;(window as unknown as { wallsDown?: unknown }).wallsDown = { api: created.api, ...created.debug }
    return () => {
      alive = false
      created.dispose()
      ctl.current = null
    }
  }, [content, pixelRatio])

  useEffect(() => { ctl.current?.update(state) }, [state])

  // The HUD thumbs slide under the checked option. GSAP, not CSS, so a Studio seek lands them.
  const thumbsPlaced = useRef(false)
  useLayoutEffect(() => {
    const el = root.current
    if (!el) return
    el.querySelectorAll<HTMLElement>('.wd-seg').forEach(seg => {
      const on = seg.querySelector<HTMLElement>('[aria-checked="true"]')
      const thumb = seg.querySelector<HTMLElement>('.wd-thumb')
      if (!on || !thumb) return
      const to = { x: on.offsetLeft, width: on.offsetWidth }
      if (!thumbsPlaced.current) gsap.set(thumb, to)
      else gsap.to(thumb, { ...to, duration: 0.28 * motionScale(), ease: 'power3.out', overwrite: true })
    })
    thumbsPlaced.current = true
  }, [state.walls, state.floor])

  // A need that is met fills its bar and rolls its status in.
  const shownMet = useRef(new Set(state.met))
  useLayoutEffect(() => {
    const el = root.current
    if (!el) return
    for (const id of state.met) {
      if (shownMet.current.has(id)) continue
      const li = el.querySelector<HTMLElement>(`.wd-needs li[data-need="${id}"]`)
      if (!li) continue
      const i = [...el.querySelectorAll('.wd-needs li')].indexOf(li)
      const k = motionScale()
      gsap.fromTo(li.querySelector('.wd-track i'), { scaleX: 0 }, { scaleX: 1, duration: 0.6 * k, delay: 0.08 * (i % 2) * k, ease: 'power3.out' })
      gsap.fromTo(li.querySelector('.wd-need-status'), { yPercent: 60, opacity: 0 }, { yPercent: 0, opacity: 1, duration: 0.35 * k, delay: 0.08 * (i % 2) * k, ease: 'power2.out', clearProps: 'transform,opacity' })
    }
    shownMet.current = new Set(state.met)
  }, [state.met])

  // Reserving: the button pops and its check spins in, and the note rolls to the confirmed dates.
  const wasBooked = useRef(state.booked)
  useLayoutEffect(() => {
    const el = root.current
    const before = wasBooked.current
    wasBooked.current = state.booked
    if (!el || !state.booked || before) return
    const k = motionScale()
    el.querySelectorAll<HTMLElement>('.wd-reserve').forEach(button => {
      gsap.fromTo(button, { scale: 1 }, { scale: 1.04, duration: 0.14 * k, yoyo: true, repeat: 1, ease: 'power2.out', clearProps: 'transform' })
      const tick = button.querySelector('.wd-icon')
      if (tick) gsap.fromTo(tick, { scale: 0, rotate: -40 }, { scale: 1, rotate: 0, duration: 0.45 * k, delay: 0.08 * k, ease: 'back.out(2.6)', clearProps: 'transform' })
    })
    const note = el.querySelector('.wd-note')
    if (note) gsap.fromTo(note, { yPercent: 60, opacity: 0 }, { yPercent: 0, opacity: 1, duration: 0.35 * k, delay: 0.1 * k, ease: 'power2.out', clearProps: 'transform,opacity' })
  }, [state.booked])

  // The range pill appears on check-in and stretches to checkout.
  const lastRange = useRef<string | null>(null)

  const api = () => ctl.current?.api
  const nights = state.checkIn !== null && state.checkOut !== null ? state.checkOut - state.checkIn : 0
  const price = priceOf(c, nights)
  const total = useRoll(price.total)
  const stay = useRoll(price.stay)
  const service = useRoll(price.service)
  const met = c.needs.filter(n => state.met.includes(n.id)).length
  const roomName = state.room ? c.rooms.find(r => r.id === state.room)?.name : c.chip.home
  const roomNeeds = c.needs.filter(n => n.room === state.room).map(n => n.label)
  const status = `${c.chip.floor[state.floor]}, ${roomName}${roomNeeds.length ? `: ${roomNeeds.join(', ')}` : ''}. ${c.needsCount(met, c.needs.length)}`
  const week = c.week
  const index = (day: number | null) => (day === null ? -1 : week.findIndex(d => d.day === day))
  const i0 = index(state.checkIn)
  const i1 = index(state.checkOut)
  const range = i0 >= 0 ? { from: i0, to: i1 >= 0 ? i1 : i0 } : null
  const dateOf = (i: number) => `${week[i]?.label} ${week[i]?.day}`
  const booked = state.booked && nights > 0
  /** The reserve button, in the card and in the phone's bottom bar. */
  const reserveButton = <button type="button" className="wd-reserve" data-ready={nights > 0 || undefined} data-booked={booked || undefined}
    onClick={() => api()?.reserve()}>
    {booked && <Icon name="check" size={20} stroke={3} />}<Roll text={booked ? c.booked : nights ? c.reserve : c.check} />
  </button>
  const rangeKey = range ? `${range.from}-${range.to}` : null
  useLayoutEffect(() => {
    const pill = root.current?.querySelector<HTMLElement>('.wd-range')
    const before = lastRange.current
    lastRange.current = rangeKey
    if (!pill || !range || before === rangeKey) return
    const week = pill.parentElement!.clientWidth / 7
    const to = { x: range.from * week, width: (range.to - range.from + 1) * week }
    const [b0, b1] = before ? before.split('-').map(Number) : [range.from, range.from]
    const k = motionScale()
    if (!before) gsap.fromTo(pill, { x: to.x + week * 0.1, width: week * 0.8, opacity: 0 }, { ...to, opacity: 1, duration: 0.3 * k, ease: 'back.out(1.6)' })
    else gsap.fromTo(pill, { x: b0 * week, width: (b1 - b0 + 1) * week }, { ...to, duration: 0.35 * k, ease: 'power3.out' })
  }, [rangeKey])

  return (
    <main ref={root} className="wd" data-walls={state.walls} data-floor={state.floor} data-room={state.room ?? undefined}>
      <header className="wd-top">
        <div className="wd-brand" aria-label={c.brand}>{c.brand}</div>
        <button type="button" className="wd-search" aria-label={`${c.search.where}, ${c.search.when}, ${c.search.who}`}>
          <span>{c.search.where}</span><i /><span>{c.search.when}</span><i /><span className="wd-search-who">{c.search.who}</span>
          <b><Icon name="search" size={16} stroke={2.6} /></b>
        </button>
        <nav className="wd-top-end">
          <a href="#" className="wd-host">{c.host}</a>
          <button type="button" className="wd-avatar" aria-label={c.menu}><Icon name="menu" size={16} /><span><Icon name="user" size={18} /></span></button>
        </nav>
      </header>

      <div className="wd-body">
        <section className="wd-main">
          <div className="wd-titlerow">
            <h1>{c.title}</h1>
            <div className="wd-actions">
              <button type="button"><Icon name="share" size={16} />{c.share}</button>
              <button type="button"><Icon name="heart" size={16} />{c.save}</button>
            </div>
          </div>
          <p className="wd-meta">{c.meta}<span aria-hidden="true"> · </span><b><Icon name="star" size={13} stroke={0} />{c.rating.toFixed(2)}</b><span aria-hidden="true"> · </span><u>{c.reviews}</u></p>

          <div className="wd-stage">
            <div className="wd-stage-view" tabIndex={0} role="img" aria-label={`${c.title}: ${c.chip.floor[state.floor]}, ${roomName}`} />
            <span className="wd-chip"><b>{c.chip.floor[state.floor]}</b><span>{roomName}</span></span>
            <div className="wd-hud" role="toolbar" aria-label={c.tools.label}>
              <button type="button" className="wd-hud-turn" aria-label={c.tools.rotateLeft} onClick={() => api()?.turn(-1)}><Icon name="turnLeft" size={20} /></button>
              <div className="wd-seg" role="radiogroup" aria-label={c.tools.wallsDown} onKeyDown={radioKeys}>
                <i className="wd-thumb" aria-hidden="true" />
                {(['up', 'down'] as const).map(w => (
                  <button key={w} type="button" role="radio" aria-checked={state.walls === w} tabIndex={state.walls === w ? 0 : -1} data-walls={w} onClick={() => api()?.setWalls(w)}>
                    <Icon name={w === 'up' ? 'wallsUp' : 'wallsDown'} size={18} /><span>{w === 'up' ? c.tools.wallsUp : c.tools.wallsDown}</span>
                  </button>
                ))}
              </div>
              <div className="wd-seg" role="radiogroup" aria-label={c.tools.upstairs} onKeyDown={radioKeys}>
                <i className="wd-thumb" aria-hidden="true" />
                {(['upper', 'ground'] as Floor[]).map(f => (
                  <button key={f} type="button" role="radio" aria-checked={state.floor === f} tabIndex={state.floor === f ? 0 : -1} data-floor={f} onClick={() => api()?.setFloor(f)}>
                    <Icon name={f === 'upper' ? 'upstairs' : 'ground'} size={18} /><span>{f === 'upper' ? c.tools.upstairs : c.tools.ground}</span>
                  </button>
                ))}
              </div>
              <button type="button" className="wd-hud-turn" aria-label={c.tools.rotateRight} onClick={() => api()?.turn(1)}><Icon name="turnRight" size={20} /></button>
            </div>
          </div>

          <div className="wd-tiles" role="group" aria-label={c.roomsLabel}>
            {c.rooms.map(r => (
              <button key={r.id} type="button" className="wd-tile" aria-pressed={state.room === r.id} data-room={r.id} onClick={() => api()?.selectRoom(state.room === r.id ? null : r.id)}>
                <canvas data-print={r.id} data-bg="#F4F2EC" aria-hidden="true" />
                <span>{r.name}</span>
              </button>
            ))}
          </div>
        </section>

        <aside className="wd-card">
          <p className="wd-price"><b>{formatMoney(c.nightly, c)}</b><span>{c.night}</span><em><Icon name="star" size={13} stroke={0} />{c.rating.toFixed(2)}</em></p>

          <div className="wd-dates">
            <p className="wd-dates-head"><span>{c.checkIn}</span><span>{c.checkOut}</span><small>{c.month}</small></p>
            <div className="wd-week" role="group" aria-label={`${c.checkIn} – ${c.checkOut}`} onKeyDown={e => {
              // Arrow keys walk the days; Enter or Space picks one.
              const delta = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
              if (!delta) return
              e.preventDefault()
              const days = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('.wd-day')]
              const i = days.indexOf(document.activeElement as HTMLButtonElement)
              days[Math.min(days.length - 1, Math.max(0, (i < 0 ? 0 : i) + delta))].focus()
            }}>
              {range && <i className="wd-range" />}
              {week.map((d, i) => {
                const edge = i === range?.from || i === range?.to
                const inside = range && i > range.from && i < range.to
                return (
                  <button key={d.day} type="button" className="wd-day" data-edge={edge || undefined} data-inside={inside || undefined} aria-pressed={!!edge} aria-label={`${d.label} ${c.month} ${d.day}`} onClick={() => api()?.pickDate(d.day)}>
                    <small>{d.label}</small><b>{d.day}</b>
                  </button>
                )
              })}
            </div>
          </div>

          <section className="wd-needs" aria-label={c.needsTitle}>
            <h2>{c.needsTitle}<span data-done={met === c.needs.length || undefined}>{met === c.needs.length && <Icon name="check" size={12} stroke={3} />}{c.needsCount(met, c.needs.length)}</span></h2>
            <ul>
              {c.needs.map(n => {
                const ok = state.met.includes(n.id)
                return (
                  <li key={n.id} data-need={n.id} data-met={ok || undefined}>
                    <Icon name={NEED_ICON[n.id]} size={22} />
                    <span className="wd-need-label">{n.label}</span>
                    <span className="wd-need-status">{ok ? n.met : c.notChecked}</span>
                    <span className="wd-track"><i style={shownMet.current.has(n.id) || ok ? undefined : { transform: 'scaleX(0)' }} /></span>
                  </li>
                )
              })}
            </ul>
          </section>

          <dl className="wd-sum">
            <div><dt>{nights ? `${formatMoney(c.nightly, c)} × ${c.nights(nights)}` : c.stay}</dt><dd>{nights ? formatMoney(stay, c) : '—'}</dd></div>
            <div><dt>{c.cleaning}</dt><dd>{nights ? formatMoney(price.cleaning, c) : '—'}</dd></div>
            <div><dt>{c.service}</dt><dd>{nights ? formatMoney(service, c) : '—'}</dd></div>
            <div className="wd-total"><dt>{c.total}</dt><dd data-empty={!nights || undefined}>{nights ? formatMoney(total, c) : '—'}</dd></div>
          </dl>
          {reserveButton}
          <p className="wd-note" data-booked={booked || undefined}>{booked ? c.confirmed(`${dateOf(i0)} – ${dateOf(i1)} ${c.month}`) : c.notCharged}</p>
        </aside>
      </div>

      <footer className="wd-bar">
        <p><b>{nights ? formatMoney(total, c) : formatMoney(c.nightly, c)}</b><span>{nights ? `${c.nights(nights)} · ${c.month} ${state.checkIn}–${state.checkOut}` : c.night}</span></p>
        {reserveButton}
      </footer>

      <canvas ref={canvas} className="wd-overlay" aria-hidden="true" />
      <p className="wd-credit">{c.credit}</p>
      <p className="wd-sr" aria-live="polite">{status}</p>
    </main>
  )
}

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import '@fontsource/barlow-condensed/500.css'
import '@fontsource/barlow-condensed/600.css'
import '@fontsource/be-vietnam-pro/400.css'
import '@fontsource/be-vietnam-pro/500.css'
import './page.css'
import { ART } from './assets'
import { createCabin, initialState, type CabinApi, type CabinState } from './cabin'
import { DEFAULT_CONTENT, type Content } from './content'

export type { CabinApi } from './cabin'

type Props = {
  /** Every visible string. Pass a stable object; a new one restarts the page. */
  content?: Content
  /** Receives the page controls once the cabin is mounted. */
  onReady?: (api: CabinApi) => void
}

type MorphItem = { text: string; key: number; state: 'still' | 'in' | 'out' }

const segmenters = new Map<string, Intl.Segmenter>()
/** Splits by grapheme so a Vietnamese letter and its stacked marks always move together. */
function graphemes(text: string, locale: string) {
  let seg = segmenters.get(locale)
  if (!seg) { seg = new Intl.Segmenter(locale, { granularity: 'grapheme' }); segmenters.set(locale, seg) }
  return [...seg.segment(text.normalize('NFC'))].map(s => s.segment)
}

/** Letters that animate one after another. */
function Letters({ text, locale }: { text: string; locale: string }) {
  let i = 0
  return <>{text.split(' ').map((word, w) => <span key={w}>
    {w > 0 && ' '}
    <span className="sky-w">{graphemes(word, locale).map(ch => <span key={i} className="sky-c" style={{ '--i': i++ } as React.CSSProperties}>{ch}</span>)}</span>
  </span>)}</>
}

/**
 * Text that rolls in place. Every option is laid out invisibly in the same cell, so the block is as
 * large as the largest option and nothing around it moves.
 */
function Morph({ text, slots, locale, letters = true }: { text: string; slots: string[]; locale: string; letters?: boolean }) {
  const [items, setItems] = useState<MorphItem[]>([{ text, key: 0, state: 'still' }])
  useLayoutEffect(() => {
    setItems(prev => {
      const last = prev[prev.length - 1]
      if (last.text === text) return prev
      return [{ ...last, state: 'out' }, { text, key: last.key + 1, state: 'in' }]
    })
    const timer = window.setTimeout(() => setItems(prev => prev.filter(item => item.state !== 'out')), 900)
    return () => clearTimeout(timer)
  }, [text])
  const render = (t: string) => letters ? <Letters text={t} locale={locale} /> : t
  return <span className="sky-morph" data-letters={letters || undefined}>
    {slots.map(slot => <span key={slot} className="sky-morph-slot" aria-hidden="true">{render(slot)}</span>)}
    {items.map(item => <span key={item.key} className="sky-morph-word" data-roll={item.state} aria-hidden={item.state === 'out' || undefined}>
      {render(item.text)}
    </span>)}
  </span>
}

const lines = (text: string) => text.split('\n').map((line, i) => <span key={i} className="sky-line">{line}</span>)

export default function PhoAboveTheClouds({ content = DEFAULT_CONTENT, onReady }: Props = {}) {
  const root = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const api = useRef<CabinApi | null>(null)
  const readyCallback = useRef(onReady)
  readyCallback.current = onReady
  const [state, setState] = useState<CabinState>(initialState)

  useEffect(() => {
    setState(initialState())
    const page = createCabin(root.current!, content, setState)
    api.current = page.api
    readyCallback.current?.(page.api)
    return () => {
      api.current = null
      page.destroy()
    }
  }, [content])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const c = api.current
      if (!c || c.state().view !== 'detail') return
      if (e.key === 'Escape') c.close()
      else if (e.key === 'ArrowDown' || e.key === 'ArrowRight') { e.preventDefault(); c.next(1) }
      else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') { e.preventDefault(); c.next(-1) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // The selection fill slides to the active row. Every row is observed, not just the list: when the
  // display font arrives the rows narrow while the wrapping list keeps its size, and the fill must
  // follow. It is also measured again as the detail view opens.
  useLayoutEffect(() => {
    const box = list.current
    if (!box) return
    const measure = () => {
      const row = box.querySelectorAll<HTMLElement>('[data-row]')[state.focus]
      if (!row) return
      box.style.setProperty('--fy', `${row.offsetTop}px`)
      box.style.setProperty('--fx', `${row.offsetLeft}px`)
      box.style.setProperty('--fw', `${row.offsetWidth}px`)
      box.style.setProperty('--fh', `${row.offsetHeight}px`)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(box)
    box.querySelectorAll('[data-row]').forEach(row => observer.observe(row))
    document.fonts.ready.then(measure)
    document.fonts.addEventListener('loadingdone', measure)
    return () => {
      observer.disconnect()
      document.fonts.removeEventListener('loadingdone', measure)
    }
  }, [state.focus, state.view])

  const call = (fn: (c: CabinApi) => void) => () => { if (api.current) fn(api.current) }
  const { copy, locale, ingredients } = content
  const view = state.view
  const active = ingredients[state.focus] ?? ingredients[0]
  const detail = view === 'detail'
  const style = { '--paper': ART.paper ? `url(${ART.paper})` : 'none' } as React.CSSProperties

  return <div className="sky" ref={root} lang={locale.slice(0, 2)} data-view={view} data-phase={state.phase}
    data-raised={state.raised || undefined} style={style}>

    <div className="sky-stage" data-el="stage">
      <canvas className="sky-canvas" data-el="canvas" aria-hidden="true" />
      <i className="sky-vignette" aria-hidden="true" />
      <div className="sky-shade" data-el="shade-hit" data-press="shade" role="slider" tabIndex={detail ? -1 : 0}
        aria-label={copy.aria.shade} aria-valuemin={0} aria-valuemax={100} aria-valuenow={0} aria-orientation="vertical" />
      <p className="sky-hint" data-el="hint" aria-hidden="true">
        <svg viewBox="0 0 24 24"><path d="M6 14l6-6 6 6" /></svg>{copy.shadeHint}
      </p>
      <div className="sky-pins" role="group" aria-label={copy.aria.ingredients} inert={!detail || undefined}>
        {ingredients.map((ing, i) => <button key={ing.id} type="button" className="sky-pin" data-pin={i} data-press={`pin-${i}`}
          data-active={i === state.focus || undefined} style={{ '--i': i } as React.CSSProperties}
          aria-label={ing.name} onClick={() => api.current?.focusIngredient(i)} />)}
      </div>
      <svg className="sky-leader" aria-hidden="true"><line data-el="leader" /></svg>
      <div className="sky-loupe" data-el="loupe" aria-hidden="true" style={{ backgroundImage: ART.closeup ? `url(${ART.closeup})` : 'none' }}>
        <span className="sky-loupe-label"><Morph text={active.name} slots={ingredients.map(i => i.name)} locale={locale} /></span>
      </div>
    </div>

    <section className="sky-intro" inert={view !== 'closed' || undefined}>
      <p className="sky-brand">{content.brand}</p>
      <div className="sky-intro-body">
        <p className="sky-intro-kicker">{copy.introKicker}</p>
        <button type="button" className="sky-open" data-press="open" onClick={call(c => c.open())}>{copy.openMenu}</button>
      </div>
    </section>

    <div className="sky-book">
      <div className="sky-leaf" data-el="leaf">
        <div className="sky-face sky-front" data-el="front" role="button" tabIndex={view === 'closed' ? 0 : -1}
          aria-label={`${copy.aria.cover}: ${copy.openMenu}`}
          onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); api.current?.open() } }}>
          <i className="sky-grain" aria-hidden="true" />
          <p className="sky-cover-kicker">{copy.coverKicker}</p>
          <h2 className="sky-cover-title">{lines(copy.coverTitle)}<i className="sky-route" aria-hidden="true" /></h2>
          <p className="sky-cover-foot">{copy.coverFoot}</p>
          <i className="sky-hole-edge" aria-hidden="true" />
          <i className="sky-turn" aria-hidden="true" />
        </div>
        <i className="sky-edge" aria-hidden="true" />
        <div className="sky-face sky-back" inert={view === 'closed' || undefined}>
          <i className="sky-grain" aria-hidden="true" />
          <i className="sky-glint" aria-hidden="true" />
          <main className="sky-page">
            <header className="sky-head">
              <p className="sky-brand">{content.brand}</p>
              <nav className="sky-nav" aria-label={copy.nav.label}>
                <a href="#dining">{copy.nav.dining}</a><a href="#cabins">{copy.nav.cabins}</a><a href="#routes">{copy.nav.routes}</a>
              </nav>
            </header>
            <div className="sky-page-body">
              <p className="sky-kicker">{copy.kicker}</p>
              <h1 className="sky-title">{copy.title}</h1>
              <p className="sky-dek">{copy.dek}</p>
              <p className="sky-routes"><i aria-hidden="true" />{copy.routes}</p>
              <button type="button" className="sky-cta" data-press={detail ? 'back' : 'inspect'}
                onClick={call(c => detail ? c.close() : c.inspect())} aria-expanded={detail}>
                <Morph text={detail ? copy.back : copy.inspect} slots={[copy.inspect, copy.back]} locale={locale} />
              </button>
              <div className="sky-list-block">
                <p className="sky-list-title">{copy.listTitle}</p>
                <ul className="sky-list" ref={list} data-detail={detail || undefined}>
                  <i className="sky-list-fill" aria-hidden="true" />
                  {ingredients.map((ing, i) => <li key={ing.id}>
                    <button type="button" className="sky-row" data-row={i} data-press={`row-${i}`}
                      aria-pressed={detail && state.focus === i} onClick={() => api.current?.focusIngredient(i)}>{ing.name}</button>
                  </li>)}
                </ul>
                <p className="sky-note" aria-live="polite">
                  <Morph text={detail ? active.note : copy.asPictured} slots={[copy.asPictured, ...ingredients.map(i => i.note)]} locale={locale} letters={false} />
                </p>
              </div>
            </div>
            <footer className="sky-foot">
              <p>{copy.footnote}</p>
              <p>{copy.credit}</p>
              {ART.placeholder && <p className="sky-badge">{copy.placeholderBadge}</p>}
            </footer>
          </main>
          <i className="sky-turn" aria-hidden="true" />
        </div>
      </div>
    </div>
    <i className="sky-touch" data-el="touch" aria-hidden="true" />
  </div>
}

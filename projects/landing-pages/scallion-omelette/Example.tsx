import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import '@fontsource-variable/phudu/index.css'
import '@fontsource/be-vietnam-pro/400.css'
import '@fontsource/be-vietnam-pro/500.css'
import '@fontsource/be-vietnam-pro/600.css'
import './page.css'
import { ART } from './assets'
import { DEFAULT_CONTENT, dishName, formatNumber, type Content, type Dish, type DishId } from './content'
import { PINS } from './pins'
import { createTable, initialState, type TableApi, type TableState } from './table'

export type { TableApi } from './table'

type Props = {
  /** Every visible string, label and price. Pass a stable object; a new one restarts the hero. */
  content?: Content
  /** Receives the page controls once the hero is mounted. */
  onReady?: (api: TableApi) => void
}

type MorphItem = { text: string; key: number; state: 'still' | 'in' | 'out' }

const segmenters = new Map<string, Intl.Segmenter>()
/** Splits by grapheme so a Vietnamese letter and its stacked marks always move together. */
function graphemes(text: string, locale: string) {
  let seg = segmenters.get(locale)
  if (!seg) { seg = new Intl.Segmenter(locale, { granularity: 'grapheme' }); segmenters.set(locale, seg) }
  return [...seg.segment(text.normalize('NFC'))].map(s => s.segment)
}

/** Letters that animate one after another; `\n` starts a new authored line. */
function Letters({ text, locale }: { text: string; locale: string }) {
  let i = 0
  return <>{text.split('\n').map((line, l) => <span key={l} className="so-line">
    {line.split(' ').map((word, w) => <span key={w}>
      {w > 0 && ' '}
      <span className="so-w">{graphemes(word, locale).map(ch => <span key={i} className="so-c" style={{ '--i': i++ } as React.CSSProperties}>{ch}</span>)}</span>
    </span>)}
  </span>)}</>
}

/**
 * Text that morphs in place, letter by letter. Every option is laid out invisibly in the same
 * cell, so the block is always as large as the largest option and nothing around it moves.
 */
function Morph({ text, slots, locale }: { text: string; slots: string[]; locale: string }) {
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
  return <span className="so-morph">
    {slots.map(slot => <span key={slot} className="so-morph-slot" aria-hidden="true"><Letters text={slot} locale={locale} /></span>)}
    {items.map(item => <span key={item.key} className="so-morph-word" data-roll={item.state} aria-hidden={item.state === 'out' || undefined}>
      <Letters text={item.text} locale={locale} />
    </span>)}
  </span>
}

/**
 * A price on rolling digit wheels. Columns are keyed from the right, so the units stay put and a
 * new leading digit grows in on the left. Each wheel retargets from wherever it is.
 */
function Odometer({ value, locale, blank = false }: { value: number; locale: string; blank?: boolean }) {
  const text = formatNumber(value, locale)
  const chars = [...text]
  // Only a column that appears after the first render (a new leading digit) grows in.
  const first = useRef(chars.length)
  return <span className="so-odo">
    <span className="so-sr">{text}</span>
    <span className="so-odo-row" aria-hidden="true">
      {chars.map((ch, i) => {
        const k = chars.length - 1 - i
        if (!/\d/.test(ch)) return <span key={`s${k}`} className="so-odo-sep">{ch}</span>
        const d = blank ? -1 : Number(ch)
        return <span key={`d${k}`} className="so-odo-col" data-grow={k >= first.current || undefined} style={{ '--k': k } as React.CSSProperties}>
          <span className="so-odo-strip" style={{ transform: `translateY(${-(d + 1) * 1.1}em)` }}>
            <span>&nbsp;</span>{'0123456789'.split('').map(n => <span key={n}>{n}</span>)}
          </span>
        </span>
      })}
    </span>
  </span>
}

function Photo({ dish, src }: { dish: Dish; src: string | null }) {
  return <>
    <i className="so-cast" aria-hidden="true" />
    <i className="so-contact" aria-hidden="true" />
    {src
      ? <img src={src} alt="" draggable={false} />
      : <span className="so-blank" aria-hidden="true"><span>{dish.id}</span></span>}
  </>
}

const sizeVars = (dish: Dish) => ({ '--size': dish.sizeCm / ART.frameCm, '--cm': dish.sizeCm, '--height': dish.heightCm }) as React.CSSProperties

export default function ScallionOmelettePage({ content = DEFAULT_CONTENT, onReady }: Props = {}) {
  const root = useRef<HTMLDivElement>(null)
  const chips = useRef<HTMLDivElement>(null)
  const api = useRef<TableApi | null>(null)
  const readyCallback = useRef(onReady)
  readyCallback.current = onReady
  const [state, setState] = useState<TableState>(() => initialState(content))

  useEffect(() => {
    setState(initialState(content))
    const page = createTable(root.current!, content, setState)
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
      else if (e.key === 'ArrowRight') c.next(1)
      else if (e.key === 'ArrowLeft') c.next(-1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const { copy, locale } = content
  const dish = content.dishes.find(d => d.id === state.selected) ?? content.dishes[0]

  // The chip fill slides to the active ingredient.
  // It is measured again whenever the chips change size, for example across the phone breakpoint.
  useLayoutEffect(() => {
    const box = chips.current
    if (!box) return
    const measure = () => {
      const chip = box.querySelectorAll<HTMLElement>('[data-chip]')[state.focus]
      if (!chip) return
      box.style.setProperty('--fx', `${chip.offsetLeft}px`)
      box.style.setProperty('--fy', `${chip.offsetTop}px`)
      box.style.setProperty('--fw', `${chip.offsetWidth}px`)
      box.style.setProperty('--fh', `${chip.offsetHeight}px`)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(box)
    return () => observer.disconnect()
  }, [state.focus, dish.id, state.view])

  const call = (fn: (c: TableApi) => void) => () => { if (api.current) fn(api.current) }
  const money = (n: number) => `${formatNumber(n, locale)} ${copy.currencyLong}`
  const view = state.view
  const cta = view === 'hero' ? { label: copy.moreMenu, press: 'more', run: (c: TableApi) => c.showMenu() }
    : view === 'menu' ? { label: copy.ingredientsCta, press: 'inspect', run: (c: TableApi) => c.inspect() }
    : { label: copy.close, press: 'close', run: (c: TableApi) => c.close() }
  const hiSrc = (id: DishId) => state.hi ? ART.dishHi(id) : ART.dish(id)
  const style = { '--table': ART.table ? `url(${ART.table})` : 'none', '--table-phone': ART.tablePhone ? `url(${ART.tablePhone})` : 'none',
    '--frame-cm': ART.frameCm } as React.CSSProperties
  const loupeSrc = hiSrc(dish.id)
  const ingredients = dish.ingredients

  return <div className="so" ref={root} lang={locale.slice(0, 2)} data-phase={state.phase} data-view={view}
    data-priced={state.priced || undefined} data-placeholder={ART.placeholder || undefined} style={style}>
    <header className="so-header">
      <button type="button" className="so-wordmark" data-press="home" onClick={call(c => c.showHero())}>{copy.brand}</button>
      <nav className="so-nav" aria-label={copy.nav.label}>
        <button type="button" onClick={call(c => c.showMenu())}>{copy.nav.menu}</button>
        <a href="#address">{copy.nav.address}</a><a href="#hours">{copy.nav.hours}</a>
      </nav>
    </header>

    <div className="so-stage" data-el="stage">
      <div className="so-table" aria-hidden="true" />
      <div className="so-cam" data-el="cam" aria-hidden="true">
        {content.dishes.map(d => <figure key={d.id} className="so-dish" data-dish={d.id} data-initial={d.id === content.initial || undefined} style={sizeVars(d)}>
          <Photo dish={d} src={ART.dish(d.id)} />
        </figure>)}
      </div>
      <i className="so-ring" data-el="ring" aria-hidden="true" />
      {content.dishes.map(d => <p key={d.id} className="so-label" data-label={d.id} aria-hidden="true">
        <span className="so-label-name">{d.name.map((line, i) => <span key={i} className="so-label-line">{line}</span>)}</span><span className="so-label-price">{formatNumber(d.price, locale)}</span>
      </p>)}
      <div className="so-hits" role="group" aria-label={copy.aria.dishList} inert={view === 'hero' || undefined}>
        {content.dishes.map(d => <button key={d.id} type="button" className="so-hit" data-hit={d.id} data-press={`dish-${d.id}`}
          aria-pressed={d.id === state.selected} aria-label={copy.aria.dish(dishName(d), money(d.price))}
          onClick={call(c => view === 'menu' && c.state().selected === d.id ? c.inspect() : c.select(d.id))} />)}
      </div>

      <div className="so-scrim" onClick={call(c => c.close())} aria-hidden="true" />
      <figure className="so-detail" data-el="detail" role="group" aria-label={copy.aria.detail(dishName(dish))} inert={view !== 'detail' || undefined}>
        {content.dishes.map(d => <div key={d.id} className="so-layer" data-layer={d.id} data-initial={d.id === content.initial || undefined} style={sizeVars(d)}>
          <Photo dish={d} src={hiSrc(d.id)} />
        </div>)}
        {PINS[dish.id].map((pin, i) => <button key={`${dish.id}-${i}`} type="button" className="so-pin" data-active={i === state.focus || undefined}
          style={{ left: `${pin.u * 100}%`, top: `${pin.v * 100}%`, '--i': i } as React.CSSProperties}
          aria-label={ingredients[i]} onClick={() => api.current?.focusIngredient(i)} />)}
      </figure>
      <svg className="so-leader" aria-hidden="true"><line data-el="leader" /></svg>
      <div className="so-loupe" data-el="loupe" aria-hidden="true" style={{ backgroundImage: loupeSrc ? `url(${loupeSrc})` : 'none' }}>
        <span className="so-loupe-label"><Morph text={ingredients[state.focus] ?? ''} slots={[...new Set(content.dishes.flatMap(d => d.ingredients))]} locale={locale} /></span>
      </div>
      <div className="so-detail-nav" inert={view !== 'detail' || undefined}>
        <button type="button" data-press="prev" aria-label={copy.prev} onClick={call(c => c.next(-1))}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>
        </button>
        <button type="button" data-press="close" aria-label={copy.close} onClick={call(c => c.close())}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
        </button>
        <button type="button" data-press="next" aria-label={copy.next} onClick={call(c => c.next(1))}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7" /></svg>
        </button>
      </div>
    </div>

    <main className="so-copy" id="top">
      <div className="so-block">
        <h1 className="so-name" aria-live="polite">
          <Morph text={dish.name.join('\n')} slots={content.dishes.map(d => d.name.join('\n'))} locale={locale} />
        </h1>
        <p className="so-price">
          <Odometer value={dish.price} locale={locale} blank={!state.priced} />
          <span className="so-cur">{copy.currencyLong}</span>
        </p>
      </div>
      <div className="so-chips" ref={chips} role="group" aria-label={copy.aria.ingredients} inert={view === 'hero' || undefined}>
        <i className="so-chip-fill" aria-hidden="true" />
        {ingredients.map((name, i) => <button key={`${dish.id}-${i}`} type="button" className="so-chip" data-chip={i} data-press={`chip-${i}`}
          aria-pressed={view === 'detail' && state.focus === i} onClick={() => api.current?.focusIngredient(i)}>{name}</button>)}
      </div>
      <p className="so-note">{copy.ingredientsNote}</p>
      <button type="button" className="so-cta" data-press={cta.press} onClick={call(cta.run)} aria-expanded={view !== 'hero'}>
        <Morph text={cta.label} slots={[copy.moreMenu, copy.ingredientsCta, copy.close]} locale={locale} />
        <svg viewBox="0 0 24 24" aria-hidden="true" data-icon={view}><path d="M6 9l6 6 6-6" /></svg>
      </button>
      <section className="so-extras" aria-label={copy.extrasTitle} inert={view === 'hero' || undefined}>
        <p className="so-extras-title">{copy.extrasTitle}</p>
        <ul>
          {content.extras.map(x => <li key={x.name}><span>{x.name}</span><i className="so-leaders" aria-hidden="true" /><span>{formatNumber(x.price, locale)}</span></li>)}
        </ul>
      </section>
    </main>

    <footer className="so-foot">
      <p className="so-credit">{copy.credit}</p>
      {ART.placeholder && <p className="so-badge">{copy.placeholderBadge}</p>}
    </footer>
    <i className="so-touch" data-el="touch" aria-hidden="true" />
  </div>
}

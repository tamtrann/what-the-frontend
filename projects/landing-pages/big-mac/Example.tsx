import { useEffect, useRef, useState } from 'react'
import '@fontsource-variable/archivo/wdth.css'
import './page.css'
import { LAYERS, indexOf } from './build'
import { CONTENT, HINTS, formatPrice, position, type Content } from './content'
import { FALLBACK } from './assets'
import { createHero, type BigMacApi, type HeroState } from './hero'
import type { Look } from './look'
import type { Carton, FocusEdge } from './scene'

export type { BigMacApi } from './hero'

type Props = {
  content?: Content
  /** Receives the hero controls once the scene is mounted. */
  onReady?: (api: BigMacApi) => void
  /** A fixed device pixel ratio for recorded takes. */
  pixelRatio?: number
  /** How the 3D burger is finished: plain render, die-cut sticker or riso print. */
  look?: Look
  /** Plain white carton, or brand red outside with white board inside. */
  carton?: Carton
  /** The colour of the edge around the focused layer in the detail view. */
  focusEdge?: FocusEdge
}

const INITIAL: HeroState = { phase: 'loading', webgl: true, lid: false, apart: false, view: 'hero', focus: null, hint: 'lid' }

export default function BigMacPage({ content = CONTENT, onReady, pixelRatio, look = 'ink', carton = 'red', focusEdge = 'white' }: Props = {}) {
  const root = useRef<HTMLDivElement>(null)
  const api = useRef<BigMacApi | null>(null)
  const readyCallback = useRef(onReady)
  readyCallback.current = onReady
  const [state, setState] = useState<HeroState>(INITIAL)
  const [bag, setBag] = useState(0)

  useEffect(() => {
    const hero = createHero(root.current!, { onState: setState, onOrder: () => setBag(count => count + 1), pixelRatio, look, carton, focusEdge })
    api.current = hero.api
    readyCallback.current?.(hero.api)
    return () => {
      api.current = null
      hero.destroy()
    }
  }, [pixelRatio, look, carton, focusEdge])

  const call = (fn: (controls: BigMacApi) => void) => () => { if (api.current) fn(api.current) }
  const focus = state.focus ? content.layers[state.focus] : null
  const focusIndex = state.focus ? indexOf(state.focus) : -1
  const see = state.view === 'detail' ? 'back' : state.apart ? 'stack' : 'see'
  const ready = state.phase === 'ready'

  return <div className="bm" ref={root} data-phase="loading" data-view="hero" data-lid="closed">
    <header className="bm-header">
      <a className="bm-wordmark" href="#top">{content.brand}</a>
      <nav className="bm-nav" aria-label="Main">
        <a href="#inside" aria-current="page">Burgers</a><a href="#menu">Menu</a><a href="#menu" className="bm-wide">Restaurants</a>
      </nav>
      <button className="bm-bag" aria-label={`Bag, ${bag} ${bag === 1 ? 'item' : 'items'}`}>
        Bag <span className="bm-count" data-count={bag} key={bag}>{bag}</span>
      </button>
    </header>

    <main>
      <section className="bm-hero" id="top" aria-labelledby="bm-title">
        <div className="bm-copy">
          <h1 id="bm-title" className="bm-title"><span>{content.name[0]}</span> <span>{content.name[1]}</span></h1>
          <p className="bm-sub">{content.description}</p>
          <div className="bm-buy">
            <span className="bm-price" aria-hidden={!content.price || undefined}>{content.price ? formatPrice(content.price) : ''}</span>
            <button className="bm-order" data-press="order" disabled={!ready} onClick={call(c => c.order())}>Order a Big Mac</button>
            <button className="bm-see" data-press="see-inside" data-label={see} disabled={!ready} onClick={call(c => c.seeInside())}>
              <span data-for="see">See inside</span><span data-for="stack">Stack it back</span><span data-for="back">Back to the stack</span>
            </button>
          </div>
          <p className="bm-status" role="status">{bag > 0 ? 'Added to your order' : ''}</p>
          <p className="bm-credit">Independent design concept by What the Frontend. Not affiliated with McDonald’s.</p>
        </div>

        <div className="bm-stage" data-el="stage">
          <canvas className="bm-canvas" data-el="canvas" aria-hidden="true" />
          <i className="bm-grain" aria-hidden="true" />
          <div className="bm-grip" data-el="grip" role="slider" tabIndex={ready ? 0 : -1}
            aria-label={`${content.name.join(' ')}. Drag up to separate the layers, sideways to turn it.`}
            aria-orientation="vertical" aria-valuemin={0} aria-valuemax={100} aria-valuenow={0} aria-valuetext="Box closed" />
          <svg className="bm-leader" data-el="leader" aria-hidden="true"><path /><circle r="4.5" /></svg>
          <ol className="bm-labels" aria-label="Layers, top to bottom">
            {LAYERS.map(layer => <li key={layer.id}>
              <button className="bm-label" data-label={layer.id} tabIndex={-1} onClick={call(c => c.focus(layer.id))}>
                <span className="bm-long">{content.layers[layer.id].name}</span><span className="bm-short">{content.layers[layer.id].short}</span>
              </button>
            </li>)}
          </ol>
          <div className="bm-callout" data-el="callout" role="group" aria-label="Layer detail" aria-hidden={state.view !== 'detail' || undefined}>
            {/* The card stays and glides; only its text is replaced, rising in place. */}
            <div className="bm-callout-text" key={state.focus ?? 'none'}>
              <p className="bm-callout-name">{focus?.name ?? ''}</p>
              <p className="bm-callout-note">{focus?.note ?? ''}</p>
              <p className="bm-callout-where">{focusIndex >= 0 ? position(focusIndex, LAYERS.length) : ''}</p>
            </div>
            <div className="bm-callout-tools">
              <button data-press="up" aria-label="Layer above" onClick={call(c => c.step(1))}>↑</button>
              <button data-press="down" aria-label="Layer below" onClick={call(c => c.step(-1))}>↓</button>
              <button data-press="close" aria-label="Back to the stack" onClick={call(c => c.close())}>×</button>
            </div>
          </div>
          <p className="bm-hint" aria-hidden="true" data-hint={state.hint || 'none'}>
            {(Object.keys(HINTS) as (keyof typeof HINTS)[]).map(key => <span key={key} data-for={key}>{HINTS[key]}</span>)}
          </p>
          <span className="bm-finger" data-el="finger" aria-hidden="true" />
          {/* Loading is silent on screen: the carton simply drops in when ready. Screen readers still hear it. */}
          {state.phase === 'loading' && state.webgl && <p className="bm-loading" role="status">Loading the 3D Big Mac</p>}
          {!state.webgl && <div className="bm-fallback">
            {FALLBACK && <img src={FALLBACK} alt="A Big Mac taken apart into its nine layers above an open white carton." />}
            <p>This device can’t show the 3D view{FALLBACK ? ', so here is the build as a still' : ''}. The layers are listed below.</p>
          </div>}
        </div>
      </section>

      <section className="bm-section" id="inside" aria-labelledby="bm-inside">
        <h2 id="bm-inside">Inside the {content.name.join(' ')}</h2>
        <ol className="bm-list">
          {LAYERS.map(layer => <li key={layer.id}>
            <strong>{content.layers[layer.id].name}</strong>
            <span>{content.layers[layer.id].note}</span>
          </li>)}
        </ol>
      </section>

      <section className="bm-section" id="menu" aria-labelledby="bm-menu">
        <h2 id="bm-menu">The full burger menu</h2>
        <p>Prices and availability vary by restaurant. <a href={content.menuUrl} target="_blank" rel="noreferrer">See the burger menu on the official site</a>.</p>
      </section>
    </main>

    <footer className="bm-footer">
      <p>Independent design concept by What the Frontend. Not affiliated with McDonald’s.</p>
      <p>The burger and carton are 3D models made for this concept.</p>
    </footer>
  </div>
}

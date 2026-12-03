import { useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { gsap } from 'gsap'
import '@fontsource/baloo-2/vietnamese-700.css'
import '@fontsource/baloo-2/vietnamese-800.css'
import '@fontsource/baloo-2/latin-700.css'
import '@fontsource/baloo-2/latin-800.css'
import '@fontsource/nunito/vietnamese-600.css'
import '@fontsource/nunito/vietnamese-700.css'
import '@fontsource/nunito/latin-600.css'
import '@fontsource/nunito/latin-700.css'
import './page.css'
import './island.css'
import { TOKENS, createShop, type Line, type ShopApi, type ShopState } from './app'
import { CONTENT, formatVnd, lineOf, weightsOf, type Content, type ProductId } from './content'
import { Icon } from './icons'

export type { ShopApi } from './app'

type Props = {
  content?: Content
  onReady?: (api: ShopApi) => void
  /** Overrides the canvas pixel ratio, for example 2 in a Studio recording. */
  pixelRatio?: number
  /** Plays the opening drop once the page is ready; Studio turns it off and plays it in the take. */
  intro?: boolean
}

function initialState(content: Content): ShopState {
  const q = new URLSearchParams(location.search)
  const product = (q.get('product') as ProductId) || 'mangosteen'
  const kg = Number(q.get('kg'))
  const weights = weightsOf(content.products[product] ?? content.products.mangosteen, content)
  return {
    view: q.get('view') === 'detail' && weights.length ? 'detail' : 'home',
    product,
    kg: kg > 0 ? kg : weights[0]?.kg ?? 1,
  }
}

/** A printed product: the overlay renders the clay subject into this canvas at load and on resize. */
function Print({ subject, frame, bg, className }: { subject: string; frame: 'card' | 'tile' | 'banner' | 'thumb'; bg: string; className?: string }) {
  return <canvas className={`bhx-print ${className ?? ''}`} data-print={subject} data-frame={frame} data-bg={bg} aria-hidden="true" />
}

/** A number that rolls to each new value. */
function useRoll(value: number, duration = 0.55) {
  const [shown, setShown] = useState(value)
  const current = useRef(value)
  useEffect(() => {
    const box = { v: current.current }
    const tween = gsap.to(box, { v: value, duration, ease: 'power2.out', onUpdate: () => { current.current = box.v; setShown(box.v) } })
    return () => { tween.kill() }
  }, [value, duration])
  return Math.round(shown / 100) * 100
}

export default function PutItOnTheScale({ content = CONTENT, onReady, pixelRatio, intro = true }: Props) {
  const root = useRef<HTMLElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const ready = useRef(onReady)
  ready.current = onReady
  const c = content
  const [state, setState] = useState<ShopState>(() => initialState(content))
  const [category, setCategory] = useState<string | null>(null)
  const [lines, setLines] = useState<Line[]>(() => c.basket.lines.map(l => ({ ...l })))
  const [order, setOrder] = useState(false)
  const first = useRef(state)
  const product = c.products[state.product]
  const lineup = new URLSearchParams(location.search).has('lineup')

  useEffect(() => {
    if (!root.current || !canvas.current) return
    const created = createShop(root.current, canvas.current, first.current, {
      setView: (view, id) => flushSync(() => setState(s => ({ ...s, view, product: id }))),
      setKg: kg => setState(s => (s.kg === kg ? s : { ...s, kg })),
      setCategory: id => flushSync(() => setCategory(id)),
      addLine: line => flushSync(() => setLines(ls => {
        const key = (l: Line) => `${l.product}-${l.kg ?? 'pack'}`
        const same = ls.find(l => key(l) === key(line))
        return same ? ls.map(l => (l === same ? { ...l, qty: l.qty + 1 } : l)) : [line, ...ls]
      })),
      setOrder: placed => flushSync(() => setOrder(placed)),
    }, content, { pixelRatio, intro })
    let alive = true
    void created.api.ready.then(() => { if (alive) ready.current?.(created.api) })
    ;(window as unknown as { putItOnTheScale?: unknown }).putItOnTheScale = { api: created.api, ...created.debug }
    return () => {
      alive = false
      created.dispose()
    }
    // The shop is built once per content set and pixel ratio; `intro` only matters at that moment.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [content, pixelRatio])

  const subtotal = lines.reduce((sum, l) => sum + lineOf(l, c).price, 0)
  const total = subtotal + (lines.length ? c.basket.delivery : 0)
  const rolledSubtotal = useRoll(subtotal)
  const rolledTotal = useRoll(total)

  // QA: `?lineup=1` shows every product large, bare and on its tray, for the look review.
  if (lineup) {
    return (
      <main ref={root} className="bhx bhx-lineup" data-view="lineup">
        {(Object.keys(c.products) as ProductId[]).flatMap(id => [
          <figure key={`${id}-bare`}><span style={{ background: c.products[id].tint }}><Print subject={`bare:${id}`} frame="tile" bg={c.products[id].tint} /></span><figcaption>{c.products[id].name}</figcaption></figure>,
          <figure key={`${id}-tray`}><span style={{ background: c.products[id].tint }}><Print subject={c.products[id].weighed ? `hero:${id}` : `tray:${id}`} frame="card" bg={c.products[id].tint} /></span><figcaption>on tray</figcaption></figure>,
        ])}
        <canvas ref={canvas} className="bhx-overlay" aria-hidden="true" />
      </main>
    )
  }

  const activeCategory = c.categories.find(cat => cat.id === category) ?? null
  const shown = activeCategory ? activeCategory.products : c.bestSellers
  const weights = weightsOf(product, c)
  const selectedWeight = weights.find(w => Math.abs(w.kg - state.kg) < 1e-6) ?? weights[0]
  const inBasket = lines.some(l => l.product === state.product && l.kg !== undefined && Math.abs(l.kg - state.kg) < 1e-6)
  const extras = c.detail.extras.filter(id => id !== state.product).slice(0, 2)
  const buy = (className: string, shared: boolean) => (
    <div className={`bhx-buy ${className}`}>
      <div className="bhx-stepper"><button type="button" aria-label={c.ui.fewer}><Icon name="minus" size={18} /></button><b>1</b><button type="button" aria-label={c.ui.more}><Icon name="plus" size={18} /></button></div>
      <button type="button" className="bhx-pill bhx-add" data-panel={shared ? 'add' : undefined} data-add="" data-in={inBasket || undefined}>
        <span className="bhx-add-thumb" data-add-thumb="" style={{ background: product.tint }}><Print subject={`one:${state.product}`} frame="thumb" bg={product.tint} /></span>
        {inBasket
          ? <span>{c.detail.inBasket} · {selectedWeight?.label}</span>
          : <span>{c.detail.add} · <span data-price="" /></span>}
      </button>
    </div>
  )

  return (
    <main ref={root} className="bhx" data-view={state.view}>
      <header className="bhx-top">
        <div className="bhx-brand" aria-label={c.brand}>
          <span className="bhx-brand-soft">{c.brand.split(' XANH')[0]}</span> <b>XANH</b>
        </div>
        <label className="bhx-search">
          <Icon name="search" size={20} />
          <input placeholder={c.search} aria-label={c.search} />
        </label>
        <button className="bhx-deliver" type="button"><Icon name="pin" size={18} />{c.deliverTo}<Icon name="chevron" size={16} /></button>
        <button className="bhx-round" type="button" aria-label={c.ui.notifications}><Icon name="bell" size={20} /><i className="bhx-dot" /></button>
      </header>

      <nav className="bhx-rail" aria-label={c.ui.main}>
        {([['home', c.ui.home], ['grid', c.ui.categories], ['receipt', c.ui.orders], ['user', c.ui.account]] as const).map(([icon, label], i) => (
          <button key={icon} type="button" className="bhx-rail-item" aria-current={i === 0 ? 'page' : undefined}>
            <Icon name={icon} size={22} /><span>{label}</span>
          </button>
        ))}
      </nav>

      <section className="bhx-main">
        <div className="bhx-home" aria-hidden={state.view === 'detail' || undefined}>
          <div className="bhx-hello">
            <p>{c.greeting}</p>
            <h1>{c.question}</h1>
          </div>
          <div className="bhx-tiles" role="tablist" aria-label={c.ui.categories}>
            {c.categories.map(cat => (
              <button key={cat.id} type="button" className="bhx-tile" role="tab" aria-selected={cat.id === category} data-category={cat.id}>
                <span className="bhx-tile-art" style={{ background: cat.tint }}>
                  <Print subject={`bare:${cat.product}`} frame="tile" bg={cat.tint} />
                </span>
                {cat.id === category && <i className="bhx-tile-ring" data-flip-id="tile-ring" />}
                <span className="bhx-tile-name">{cat.name}</span>
              </button>
            ))}
          </div>
          <div className="bhx-banner">
            <div className="bhx-banner-copy">
              <p className="bhx-kicker">{c.banner.kicker}</p>
              <h2>{c.banner.title.split('\n').map((l, i) => <span key={i}>{l}</span>)}</h2>
              <p className="bhx-banner-note">{c.banner.note}</p>
              <button type="button" className="bhx-pill bhx-pill-yellow" data-category={c.products[c.banner.product].category}>{c.banner.action}</button>
            </div>
            <Print subject={`bare:${c.banner.product}`} frame="banner" bg={TOKENS.greenDeep} className="bhx-banner-art" />
          </div>
          <div className="bhx-head">
            <h2>{activeCategory ? c.labels.categoryHeading(activeCategory.name) : c.labels.bestSellers}</h2>
            <button type="button" className="bhx-link">{c.labels.seeAll}</button>
          </div>
          <div className="bhx-cards">
            {(Object.keys(c.products) as ProductId[]).map(id => {
              const p = c.products[id]
              const index = shown.indexOf(id)
              const opens = !!p.weighed
              return (
                <article key={id} className="bhx-card" data-product-card={id} hidden={index < 0} style={{ order: index }}>
                  <button type="button" className="bhx-card-open" aria-label={p.name} data-open={opens ? id : undefined} />
                  <span className="bhx-card-art" data-card="art" style={{ background: p.tint }}><Print subject={opens ? `hero:${id}` : `tray:${id}`} frame="card" bg={p.tint} /></span>
                  <h3 data-card="name">{p.name}</h3>
                  <p className="bhx-meta"><Icon name="leaf" size={14} />{p.origin}</p>
                  <p className="bhx-meta"><Icon name="clock" size={14} />{c.labels.minutes}</p>
                  <div className="bhx-card-foot">
                    <strong data-card="price">{formatVnd(p.price, c.locale)}<small>{p.unit === 'kg' ? c.detail.perKg : ''}</small></strong>
                    <button type="button" className="bhx-plus" data-card="add" data-open={opens ? id : undefined} aria-label={c.ui.addNamed(p.name)}><Icon name="plus" size={18} /></button>
                  </div>
                </article>
              )
            })}
          </div>
        </div>

        {state.view === 'detail' && (
          <article className="bhx-detail" aria-label={product.name}>
            <div className="bhx-hero" data-panel="art" />
            <button type="button" className="bhx-round bhx-back" aria-label={c.detail.back} data-close=""><Icon name="back" size={20} /></button>
            <div className="bhx-info">
              <p className="bhx-meta"><Icon name="leaf" size={15} />{product.origin}</p>
              <h1><span data-panel="name">{product.name}</span></h1>
              {product.rating && (
                <p className="bhx-rating"><Icon name="star" size={16} fill />{product.rating.score} <span>({product.rating.count})</span><span className="bhx-sep" />
                  <b data-panel="price">{formatVnd(product.price, c.locale)}{c.detail.perKg}</b></p>
              )}
              <div className="bhx-weights" role="radiogroup" aria-label={c.detail.weight}>
                <i className="bhx-weight-sel" aria-hidden="true" />
                {weights.map(w => (
                  <button key={w.label} type="button" role="radio" aria-checked={w === selectedWeight} tabIndex={w === selectedWeight ? 0 : -1} className="bhx-weight">
                    <i className="bhx-radio" />
                    <b>{w.label}</b>
                    <small>{w.note}</small>
                    <span>{formatVnd(Math.round((product.price * w.kg) / 100) * 100, c.locale)}</span>
                  </button>
                ))}
              </div>
              <h2 className="bhx-sub">{c.detail.extrasTitle}</h2>
              <ul className="bhx-extras">
                {extras.map(id => {
                  const e = c.products[id]
                  const w = weightsOf(e, c)[0]
                  return (
                    <li key={id}>
                      <span className="bhx-thumb" style={{ background: e.tint }}><Print subject={`bare:${id}`} frame="thumb" bg={e.tint} /></span>
                      <span><b>{e.name}</b><small>{w ? `${w.label} · +${formatVnd(Math.round((e.price * w.kg) / 100) * 100, c.locale)}` : ''}</small></span>
                      <i className="bhx-check" />
                    </li>
                  )
                })}
              </ul>
              {buy('bhx-buy-wide', true)}
            </div>
          </article>
        )}
        {/* On a phone the buy bar floats outside the panel, so it can grow out of the tab bar unclipped. */}
        {state.view === 'detail' && buy('bhx-buy-bar', false)}
      </section>

      <aside className="bhx-basket" aria-label={c.basket.title} data-order={order || undefined}>
        <div className="bhx-basket-head">
          <h2 data-flip-id="basket-title">{order ? c.order.title : c.basket.title}</h2>
          {!order && <span className="bhx-count">{lines.length}</span>}
        </div>
        <p className="bhx-order-note" hidden={!order}>{c.order.note}</p>
        <ul className="bhx-lines" hidden={order}>
          {lines.map(l => {
            const p = c.products[l.product]
            const info = lineOf(l, c)
            const key = `${l.product}-${l.kg ?? 'pack'}`
            return (
              <li key={key} data-line={key} data-flip-id={`line-${key}`}>
                <span className="bhx-thumb" style={{ background: p.tint }}><Print subject={l.kg ? `one:${l.product}` : `bare:${l.product}`} frame="thumb" bg={p.tint} /></span>
                <span className="bhx-line-text"><b>{p.name}</b><small>{info.label}</small><strong>{formatVnd(info.price, c.locale)}</strong></span>
                <span className="bhx-stepper bhx-stepper-s"><button type="button" aria-label={c.ui.fewer}><Icon name="minus" size={14} /></button><b>{l.qty}</b><button type="button" aria-label={c.ui.more}><Icon name="plus" size={14} /></button></span>
              </li>
            )
          })}
        </ul>
        <ol className="bhx-steps" hidden={!order}>
          {c.order.steps.map((s, i) => (
            <li key={s.label} className="bhx-step" data-done={i < 2 || undefined} data-now={i === 1 || undefined}><b>{s.label}</b><time>{s.time}</time></li>
          ))}
        </ol>
        <div className="bhx-promo" hidden={order}><Icon name="tag" size={18} /><span>{c.basket.promo}</span><button type="button" className="bhx-pill bhx-pill-s">{c.basket.apply}</button></div>
        <dl className="bhx-totals">
          <div className="bhx-sub-row" hidden={order}><dt>{c.labels.subtotal}</dt><dd>{formatVnd(rolledSubtotal, c.locale)}</dd></div>
          <div className="bhx-sub-row" hidden={order}><dt>{c.labels.delivery}</dt><dd>{formatVnd(lines.length ? c.basket.delivery : 0, c.locale)}</dd></div>
          <div className="bhx-total" data-flip-id="basket-total"><dt>{c.labels.total}</dt><dd>{formatVnd(rolledTotal, c.locale)}</dd></div>
        </dl>
        <button type="button" className="bhx-pill bhx-checkout" data-flip-id="basket-cta" data-checkout={order ? undefined : ''}>
          {order ? c.order.track : `${c.basket.checkout} · ${formatVnd(rolledTotal, c.locale)}`}
        </button>
      </aside>

      <nav className="bhx-tabbar" aria-label={c.ui.main}>
        <button type="button" className="bhx-tab bhx-tab-on"><Icon name="home" size={20} /><span>{c.ui.home}</span></button>
        <button type="button" className="bhx-tab" aria-label={c.ui.categories}><Icon name="grid" size={20} /></button>
        <button type="button" className="bhx-tab" aria-label={c.basket.title}><Icon name="basket" size={20} /><i className="bhx-badge">{lines.length}</i></button>
        <button type="button" className="bhx-tab" aria-label={c.ui.account}><Icon name="user" size={20} /></button>
      </nav>

      <canvas ref={canvas} className="bhx-overlay" aria-hidden="true" />
      <p className="bhx-credit">{c.credit}</p>
    </main>
  )
}

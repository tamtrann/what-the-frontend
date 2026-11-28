import { Application, Assets, BlurFilter, Container, Rectangle, Sprite, Texture, type Filter } from 'pixi.js'
import { ART } from './assets'
import { DESKTOP_FRAMING, planeAt, type Framing } from './framing'
import { BLOOM, DEPTH, PARALLAX, SWEEP } from './layout'
import { createSteam } from './steam'

/** Everything the stage draws follows from these values; the controller owns them. */
export type Pose = {
  /** 0 = focused on the menu card at the lens, 1 = focused on the bowl. */
  focus: number
  /** 0 = shade down, 1 = shade fully up. */
  shade: number
  /** 0–1: how much sun reaches the cabin, derived from the shade. */
  sun: number
  /** 0–1: the camera moving in on the bowl. */
  dolly: number
  /** Seconds on the take clock; the steam and clouds are a pure function of it. */
  time: number
}

const smooth = (a: number, b: number, v: number) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t) }
const lerp = (a: number, b: number, t: number) => a + (b - a) * t

function gradientTexture(draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void, w: number, h: number) {
  const canvas = document.createElement('canvas')
  canvas.width = w; canvas.height = h
  draw(canvas.getContext('2d')!, w, h)
  return Texture.from(canvas)
}

/** A long strip: opaque on the left half, fading to clear across `feather` px in the middle. */
function edgeTexture(feather: number) {
  return gradientTexture((ctx, w, h) => {
    const g = ctx.createLinearGradient(w / 2 - feather / 2, 0, w / 2 + feather / 2, 0)
    g.addColorStop(0, 'rgba(255,255,255,1)')
    g.addColorStop(0.5, 'rgba(255,255,255,0.5)')
    g.addColorStop(1, 'rgba(255,255,255,0)')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, w, h)
  }, 2048, 8)
}

function bloomTexture() {
  return gradientTexture((ctx, w) => {
    const g = ctx.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2)
    g.addColorStop(0, 'rgba(255,246,226,1)')
    g.addColorStop(0.35, 'rgba(255,240,214,0.45)')
    g.addColorStop(1, 'rgba(255,236,206,0)')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, w, w)
  }, 256, 256)
}

async function load(url: string | null) {
  return url ? Assets.load<Texture>({ src: url, data: { autoGenerateMipmaps: true } }) : null
}

/** A plain grey block where an asset has not arrived yet. */
function block(tint: number) {
  const s = new Sprite(Texture.WHITE)
  s.tint = tint
  return s
}

export async function createStage(host: HTMLElement, canvas: HTMLCanvasElement) {
  const app = new Application()
  await app.init({
    canvas,
    resizeTo: host,
    backgroundAlpha: 0,
    antialias: false,
    autoStart: false,
    autoDensity: true,
    resolution: Math.min(window.devicePixelRatio || 1, 2),
    preference: 'webgl',
  })
  app.ticker.stop()

  const { w: SW, h: SH } = ART.source
  const ap = ART.aperture, sb = ART.shadeBox
  const [sky, shade, cabinDim, cabinSun, trayDim, traySun] = await Promise.all(
    [ART.sky, ART.shade, ART.cabinDim, ART.cabinSun, ART.trayDim, ART.traySun].map(load))
  const steamTextures = (await Promise.all(ART.steam.map(load))).filter((t): t is Texture => !!t)

  const fit = (sprite: Sprite, x: number, y: number, w: number, h: number) => {
    sprite.position.set(x, y); sprite.width = w; sprite.height = h
    return sprite
  }

  // ---- Planes, back to front, all in master-photo pixels ------------------------------------
  const skyLayer = new Container()
  // The sky panorama is set 1600 px tall with its horizon on the photo's horizon, wider than the hole.
  const skySprite = sky ? new Sprite(sky) : block(0x9aa9b3)
  const SKY_H = 1600, SKY_W = sky ? (sky.width / sky.height) * SKY_H : 4800
  fit(skySprite, 0, 0, SKY_W, SKY_H)
  skyLayer.addChild(skySprite)

  const shadeLayer = new Container()
  const shadeSprite = shade ? new Sprite(shade) : block(0x6d665e)
  fit(shadeSprite, sb.x0, sb.y0, sb.x1 - sb.x0 + 1, sb.y1 - sb.y0 + 1)
  shadeLayer.addChild(shadeSprite)

  const cabinLayer = new Container()
  const cabinDimSprite = fit(cabinDim ? new Sprite(cabinDim) : block(0x4d4740), 0, 0, SW, SH)
  const cabinSunSprite = fit(cabinSun ? new Sprite(cabinSun) : block(0x8a8178), 0, 0, SW, SH)
  const bloom = new Sprite(bloomTexture())
  bloom.anchor.set(0.5)
  bloom.position.set(BLOOM.x, BLOOM.y)
  bloom.width = bloom.height = 2600
  bloom.blendMode = 'add'
  cabinLayer.addChild(cabinDimSprite, cabinSunSprite, bloom)

  const trayLayer = new Container()
  const trayDimSprite = fit(trayDim ? new Sprite(trayDim) : block(0x55514b), 0, 0, SW, SH)
  // Skylight through the opening lifts the whole tray a little, before the sun reaches it.
  const trayAmbient = fit(traySun ? new Sprite(traySun) : block(0x8f897f), 0, 0, SW, SH)
  const traySunSprite = fit(traySun ? new Sprite(traySun) : block(0x9c968c), 0, 0, SW, SH)
  const sweep = new Sprite(edgeTexture(Math.round((SWEEP.feather / 24000) * 2048)))
  sweep.anchor.set(0.5)
  sweep.width = 24000; sweep.height = 24000
  sweep.rotation = Math.atan2(SWEEP.n.y, SWEEP.n.x)
  trayLayer.addChild(trayDimSprite, trayAmbient, traySunSprite, sweep)
  traySunSprite.mask = sweep
  if (!trayDim) { trayDimSprite.height = SH * 0.42; trayDimSprite.y = SH * 0.58 }
  for (const s of [trayAmbient, traySunSprite]) if (!traySun) { s.height = SH * 0.42; s.y = SH * 0.58 }

  const steam = createSteam(steamTextures)

  app.stage.addChild(skyLayer, shadeLayer, cabinLayer, trayLayer, steam.layer)

  const blurs = {
    sky: new BlurFilter({ strength: 0, quality: 4 }),
    cabin: new BlurFilter({ strength: 0, quality: 4 }),
    shade: new BlurFilter({ strength: 0, quality: 4 }),
    tray: new BlurFilter({ strength: 0, quality: 4 }),
    steam: new BlurFilter({ strength: 0, quality: 3 }),
  }

  // ---- Framing ------------------------------------------------------------------------------
  let framing: Framing = DESKTOP_FRAMING
  let W = 0, H = 0, s0 = 1
  function measure() {
    W = host.clientWidth; H = host.clientHeight
    s0 = planeAt(W, H, framing, 1, 0).s0
  }
  measure()

  /** Scale and position of a plane that follows the dolly by `k`. */
  const plane = (k: number, dolly: number) => planeAt(W, H, framing, k, dolly)
  function place(layer: Container, k: number, dolly: number) {
    const p = plane(k, dolly)
    layer.scale.set(p.s)
    layer.position.set(p.x, p.y)
    return p
  }

  /** Thin-lens defocus: blur grows with the difference in dioptres from the focused distance. */
  function defocus(depth: number, focusDist: number) {
    const inv = Number.isFinite(depth) ? 1 / depth : 0
    return framing.blurPerDioptre * (s0 * SW / 1440) * Math.abs(inv - 1 / focusDist)
  }
  const areas = new WeakMap<Container, Rectangle>()
  function setBlur(layer: Container, filter: BlurFilter, strength: number, extra: Filter[] = []) {
    const on = strength > 0.35
    filter.strength = strength
    const list = [...extra, ...(on ? [filter] : [])]
    layer.filters = list.length ? list : null
    if (!list.length) { layer.filterArea = undefined; return }
    // The filter area is in the layer's own (master-photo) pixels: clip it to the visible stage.
    let area = areas.get(layer)
    if (!area) { area = new Rectangle(); areas.set(layer, area) }
    const s = layer.scale.x
    area.x = -layer.x / s; area.y = -layer.y / s; area.width = W / s; area.height = H / s
    layer.filterArea = area
  }

  function render(pose: Pose) {
    const { dolly, shade: v, sun } = pose
    const tray = place(trayLayer, PARALLAX.tray, dolly)
    place(steam.layer, PARALLAX.tray, dolly)
    place(cabinLayer, PARALLAX.cabin, dolly)
    place(shadeLayer, PARALLAX.cabin, dolly)
    place(skyLayer, PARALLAX.sky, dolly)

    // The shade slides up into its pocket behind the bezel.
    shadeSprite.y = sb.y0 - v * (ap.y1 - ap.y0 + 60)
    // Clouds drift slowly past the window.
    skySprite.x = ap.x0 - 380 - ((pose.time * 14) % 400)
    skySprite.y = 0

    cabinSunSprite.alpha = sun
    bloom.alpha = 0.32 * sun * sun
    trayAmbient.alpha = 0.28 * smooth(0, 0.6, v)
    // The sun's edge travels across the tray, slower at first, so it crosses the broth past half open.
    const t = -0.08 + 1.1 * Math.pow(v, 1.6)
    sweep.position.set(SWEEP.start.x + SWEEP.n.x * SWEEP.length * t, SWEEP.start.y + SWEEP.n.y * SWEEP.length * t)
    // The penumbra widens as the edge moves away from the window.
    sweep.scale.x = (24000 / 2048) * (1 + 1.4 * Math.max(0, t))
    traySunSprite.visible = t > -0.07

    const focusDist = lerp(DEPTH.paper, DEPTH.tray, pose.focus)
    const trayBlur = defocus(DEPTH.tray, focusDist)
    setBlur(skyLayer, blurs.sky, defocus(DEPTH.sky, focusDist))
    setBlur(shadeLayer, blurs.shade, defocus(DEPTH.cabin, focusDist))
    setBlur(cabinLayer, blurs.cabin, defocus(DEPTH.cabin, focusDist))
    setBlur(trayLayer, blurs.tray, trayBlur)
    steam.update(pose.time, sun, tray.s)
    setBlur(steam.layer, blurs.steam, trayBlur + 1.2, steam.filters)
    app.render()
  }

  return {
    render,
    configure(next: Partial<Framing>) { framing = { ...framing, ...next }; measure() },
    resize() { app.resize(); measure() },
    destroy() {
      steam.destroy()
      app.destroy({ removeView: false }, { children: true, texture: false })
      for (const url of [ART.sky, ART.shade, ART.cabinDim, ART.cabinSun, ART.trayDim, ART.traySun, ...ART.steam]) {
        if (url) Assets.unload(url).catch(() => {})
      }
    },
  }
}

export type Stage = Awaited<ReturnType<typeof createStage>>

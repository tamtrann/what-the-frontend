import { Container, DisplacementFilter, Sprite, Texture } from 'pixi.js'
import { BROTH } from './layout'

/** Deterministic RNG, so every take rises the same way. */
function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Smooth tileable value noise for the displacement map: red and green carry x and y. */
function noiseTexture(size = 256) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')!
  const img = ctx.createImageData(size, size)
  const random = mulberry32(27)
  const grid = 8
  const field = () => {
    const g = Array.from({ length: grid * grid }, () => random())
    return (x: number, y: number) => {
      const gx = (x / size) * grid, gy = (y / size) * grid
      const x0 = Math.floor(gx), y0 = Math.floor(gy), tx = gx - x0, ty = gy - y0
      const at = (i: number, j: number) => g[((j + grid) % grid) * grid + ((i + grid) % grid)]
      const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty)
      return (at(x0, y0) * (1 - sx) + at(x0 + 1, y0) * sx) * (1 - sy) + (at(x0, y0 + 1) * (1 - sx) + at(x0 + 1, y0 + 1) * sx) * sy
    }
  }
  const fx = field(), fy = field()
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const o = (y * size + x) * 4
    img.data[o] = Math.round(fx(x, y) * 255)
    img.data[o + 1] = Math.round(fy(x, y) * 255)
    img.data[o + 2] = 128
    img.data[o + 3] = 255
  }
  ctx.putImageData(img, 0, 0)
  const texture = Texture.from(canvas)
  texture.source.addressMode = 'repeat'
  return texture
}

const WISPS = 5

/**
 * Photographed wisps rising off the broth. Each wisp is a pure function of the take clock: wisp
 * `i` repeats with its own period, and every cycle draws its spot, sway and size from a seeded RNG.
 * A slowly scrolling displacement map curls them as they rise.
 */
export function createSteam(textures: Texture[]) {
  const layer = new Container()
  const sprites = textures.length ? Array.from({ length: WISPS }, (_, i) => {
    const s = new Sprite(textures[i % textures.length])
    // The wisps fade in over their lower third, so the anchor sits inside that fade: the visible
    // steam begins just above the broth instead of floating clear of it.
    s.anchor.set(0.5, 0.82)
    s.blendMode = 'add'
    layer.addChild(s)
    return s
  }) : []
  const noise = noiseTexture()
  const map = new Sprite(noise)
  map.renderable = false
  map.width = map.height = 900
  layer.addChild(map)
  const displacement = new DisplacementFilter({ sprite: map, scale: 0 })
  const periods = [3.9, 4.4, 3.4, 4.8, 4.1]
  const phases = [0, 1.7, 0.6, 2.9, 3.6]

  function update(time: number, sun: number, scale: number) {
    // Displacement is in screen px; keep it proportional to the bowl on screen.
    displacement.scale.x = displacement.scale.y = 1100 * scale * 0.06
    map.position.set(BROTH.cx - 450, BROTH.cy - 900 - ((time * 90) % 900))
    const peak = 0.3 + 0.4 * sun
    sprites.forEach((s, i) => {
      const P = periods[i], u = time + phases[i]
      const cycle = Math.floor(u / P), age = (u - cycle * P) / P
      const random = mulberry32(1000 + i * 97 + cycle * 7919)
      const ax = (random() - 0.5) * 1.6, ay = (random() - 0.5) * 0.8
      const drift = (random() - 0.35) * 260
      const size = 0.75 + random() * 0.45
      s.texture = textures[(i + cycle) % textures.length]
      const rise = 520 * age
      s.position.set(BROTH.cx + ax * BROTH.rx + drift * age, BROTH.cy + ay * BROTH.ry - rise)
      const h = 1000 * size * (0.75 + 0.45 * age)
      s.height = h
      s.width = h * 0.5 * (1 + 0.25 * age)
      s.alpha = peak * Math.pow(Math.sin(Math.PI * age), 1.3)
    })
  }

  return {
    layer,
    filters: [displacement],
    update,
    destroy() { noise.destroy(true) },
  }
}

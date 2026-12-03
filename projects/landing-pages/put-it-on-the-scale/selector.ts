/**
 * The weight cards as one continuous position: 0 = the first card, 1 = the second, 2 = the third.
 * The green outline follows the finger one to one between card centres, stretches with resistance
 * past the ends, and springs onto a card on release. Weight follows the position, piecewise
 * linear between the cards' weights.
 */

const STEP = 1 / 240
const SNAP = { k: 320, c: 30 }
/** How far a release velocity carries the position, in seconds of travel. */
const THROW = 0.12
const band = (raw: number, max: number) => max * (1 - Math.exp(-raw / max))

export class WeightSelector {
  pos: number
  v = 0
  mode: 'idle' | 'drag' | 'spring' = 'idle'
  target: number
  private grabX = 0
  private grabPos = 0
  private samples: { t: number; x: number }[] = []
  private carry = 0

  constructor(readonly weights: number[], start: number, private readonly reduced = false) {
    this.pos = this.target = start
  }

  get last() {
    return this.weights.length - 1
  }

  /** Kilograms at the current position. */
  get kg() {
    const p = Math.min(this.last, Math.max(0, this.pos))
    const i = Math.min(this.last - 1, Math.floor(p))
    const f = p - i
    return this.weights[i] + (this.weights[i + 1] - this.weights[i]) * f
  }

  /** The card the outline is nearest to (or springing to). */
  get selected() {
    return this.mode === 'spring' ? this.target : Math.round(Math.min(this.last, Math.max(0, this.pos)))
  }

  get active() {
    return this.mode !== 'idle'
  }

  grab(x: number, now: number) {
    this.mode = 'drag'
    this.grabX = x
    this.grabPos = this.pos
    this.v = 0
    this.samples = [{ t: now, x }]
  }

  /** `pitch` is the distance between card centres in pixels. */
  drag(x: number, pitch: number, now: number) {
    if (this.mode !== 'drag') return
    const raw = this.grabPos + (x - this.grabX) / pitch
    this.pos = raw < 0 ? -band(-raw, 0.25) : raw > this.last ? this.last + band(raw - this.last, 0.25) : raw
    this.samples.push({ t: now, x })
    while (this.samples.length > 2 && now - this.samples[0].t > 90) this.samples.shift()
  }

  release(pitch: number, now: number) {
    if (this.mode !== 'drag') return
    const a = this.samples[0]
    const b = this.samples[this.samples.length - 1]
    const dt = Math.max(0.016, (b.t - a.t) / 1000)
    const recent = now - b.t < 100
    this.v = recent ? (b.x - a.x) / pitch / dt : 0
    this.springTo(Math.round(Math.min(this.last, Math.max(0, this.pos + this.v * THROW))), this.v)
  }

  springTo(index: number, velocity = 0) {
    this.target = Math.min(this.last, Math.max(0, index))
    this.v = velocity
    if (this.reduced) {
      this.pos = this.target
      this.v = 0
      this.mode = 'idle'
      return
    }
    this.mode = 'spring'
  }

  /** Jumps to a card with no motion. */
  set(index: number) {
    this.pos = this.target = index
    this.v = 0
    this.mode = 'idle'
  }

  step(dt: number) {
    if (this.mode !== 'spring') return
    this.carry += dt
    while (this.carry >= STEP) {
      this.carry -= STEP
      const a = SNAP.k * (this.target - this.pos) - SNAP.c * this.v
      this.v += a * STEP
      this.pos += this.v * STEP
    }
    if (Math.abs(this.target - this.pos) < 0.0015 && Math.abs(this.v) < 0.01) {
      this.pos = this.target
      this.v = 0
      this.mode = 'idle'
    }
  }
}

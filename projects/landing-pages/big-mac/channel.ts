/** One animated value driven by a finger and settled by a fixed-step spring. */
export type Spring = { k: number; c: number }

export type ChannelOptions = {
  open: Spring
  close: Spring
  tap: Spring
  /** Velocity, in units per second, above which the release direction wins. */
  flick: number
  /** Rubber band past the ends: [max stretch, resistance]. */
  over: [number, number]
  under: [number, number]
  reduced: boolean
  /** No ends: the value follows the finger without rubber-banding (an angle). */
  free?: boolean
  /**
   * Falling back toward a lower target accelerates like a dropped object (units per second
   * squared), then lands on the `land` spring, which overshoots below the target as an impact.
   */
  gravity?: number
  land?: Spring
  /** Where a release settles. Defaults to the nearer of 0 and 1, projected by velocity. */
  target?: (p: number, v: number) => number
}

export type ChannelApi = {
  grab(): void
  /** Moves the virtual finger to a raw value; values past the ends rubber-band. */
  move(p: number): void
  /** Lets go with a velocity in units per second; measured from recent moves when omitted. */
  release(velocity?: number): void
  open(): void
  close(): void
  toggle(): void
  set(p: number): void
  progress(): number
}

const STEP = 1 / 240
const WINDOW = 80

function band(raw: number, max: number, resistance: number) {
  return max * (1 - Math.exp(-raw * resistance / max))
}

export class Channel implements ChannelApi {
  p = 0
  v = 0
  target = 0
  mode: 'idle' | 'drag' | 'spring' | 'ease' | 'fall' = 'idle'
  private spring: Spring
  private ease = { from: 0, t: 0 }
  private samples: { t: number; p: number }[] = []
  private carry = 0
  /** Runs once when the channel next settles; cleared by any grab. */
  after: (() => void) | null = null

  constructor(private readonly options: ChannelOptions, private readonly onChange: () => void) {
    this.spring = options.open
  }

  get active() { return this.mode !== 'idle' }

  grab() {
    this.mode = 'drag'
    this.after = null
    this.v = 0
    this.samples = []
    this.onChange()
  }

  move(raw: number) {
    if (this.mode !== 'drag') this.grab()
    const [overMax, overRes] = this.options.over
    const [underMax, underRes] = this.options.under
    this.p = this.options.free ? raw : raw > 1 ? 1 + band(raw - 1, overMax, overRes) : raw < 0 ? -band(-raw, underMax, underRes) : raw
    const now = performance.now()
    this.samples.push({ t: now, p: this.p })
    while (this.samples.length > 2 && now - this.samples[0].t > WINDOW) this.samples.shift()
    this.onChange()
  }

  /** Velocity over the last moves, or zero if the finger stopped before letting go. */
  measured() {
    const now = performance.now()
    const recent = this.samples.filter(sample => now - sample.t <= WINDOW)
    if (recent.length < 2) return 0
    const first = recent[0], last = recent[recent.length - 1]
    return (last.p - first.p) / Math.max(0.016, (last.t - first.t) / 1000)
  }

  release(velocity?: number) {
    if (this.mode !== 'drag') return
    const v = velocity ?? this.measured()
    if (this.options.target) {
      this.go(this.options.target(this.p, v), this.options.open, v)
      return
    }
    const projected = this.p + v * 0.12
    const open = Math.abs(v) >= this.options.flick ? v > 0 : projected >= 0.5
    this.go(open ? 1 : 0, open ? this.options.open : this.options.close, v)
  }

  go(target: number, spring: Spring = this.options.tap, velocity = 0) {
    this.target = target
    this.after = null
    if (this.options.reduced) {
      this.mode = 'ease'
      this.ease = { from: this.p, t: 0 }
    } else if (this.options.gravity && target < this.p - 0.01) {
      this.mode = 'fall'
      this.v = Math.min(0, velocity)
    } else {
      this.mode = 'spring'
      this.spring = spring
      this.v = velocity
    }
    this.onChange()
  }

  open() { this.go(1) }
  close() { this.go(0) }
  toggle() { this.go(this.target > 0.5 ? 0 : 1) }
  set(p: number) { this.mode = 'idle'; this.after = null; this.p = this.target = p; this.v = 0; this.onChange() }
  progress() { return this.p }

  /** Advances the spring; returns true while it is moving. */
  step(deltaMs: number) {
    if (this.mode === 'fall') {
      this.carry += Math.min(deltaMs, 64) / 1000
      while (this.carry >= STEP && this.mode === 'fall') {
        this.carry -= STEP
        this.v -= this.options.gravity! * STEP
        this.p += this.v * STEP
        // Landing: the spring takes over with the impact speed and presses past the target.
        if (this.p <= this.target) { this.mode = 'spring'; this.spring = this.options.land ?? this.options.close }
      }
      return true
    }
    if (this.mode === 'spring') {
      this.carry += Math.min(deltaMs, 64) / 1000
      while (this.carry >= STEP) {
        this.carry -= STEP
        const { k, c } = this.spring
        this.v += (k * (this.target - this.p) - c * this.v) * STEP
        this.p += this.v * STEP
      }
      if (Math.abs(this.target - this.p) < 0.0005 * Math.max(1, Math.abs(this.target)) && Math.abs(this.v) < 0.005 * Math.max(1, Math.abs(this.target))) this.settle()
      return true
    }
    if (this.mode === 'ease') {
      this.ease.t = Math.min(1, this.ease.t + deltaMs / 160)
      const t = 1 - (1 - this.ease.t) ** 3
      this.p = this.ease.from + (this.target - this.ease.from) * t
      if (this.ease.t >= 1) this.settle()
      return true
    }
    return this.mode === 'drag'
  }

  private settle() {
    this.p = this.target
    this.v = 0
    this.mode = 'idle'
    this.carry = 0
    const after = this.after
    this.after = null
    after?.()
  }
}

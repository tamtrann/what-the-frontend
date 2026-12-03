import { DEG_PER_KG, MAX_FRUIT, type FruitPose } from './scale'

/**
 * The fruit on the pan and the dial they drive. Asking for more fruit drops them one by one from
 * above the pan, at least GAP apart; asking for fewer makes the newest ones hop off first. Only
 * fruit that have landed weigh anything, so the needle answers each landing with a kick and
 * settles on what is really on the pan.
 */

const FALL_FROM = 0.75
/** Fall time from FALL_FROM, seconds. */
const FALL = 0.3
const G = (2 * FALL_FROM) / (FALL * FALL)
const SETTLE = 0.22
const HOP = 0.26
const GAP = 0.055
/** The needle: a stiff, light spring with about 20% overshoot. */
const K = 150
const C = 8.5
/** Degrees per second added to the needle when one fruit lands. */
const KICK = 220
/** Pan travel in units per kilogram. */
const DIP_PER_KG = 0.012

type Fruit = { state: 'off' | 'falling' | 'landed' | 'leaving'; t: number }

export class Heap {
  /** How many fruit the visitor has asked for. */
  target = 0
  fruit: Fruit[] = Array.from({ length: MAX_FRUIT }, () => ({ state: 'off', t: 0 }))
  angle = 0
  velocity = 0
  private nextDrop = 0
  private poses: FruitPose[] = Array.from({ length: MAX_FRUIT }, () => ({ y: 0, s: 0, squash: 0 }))
  private grams = 100

  constructor(private readonly reduced = false) {}

  /** Switches to another product's fruit: how many the pan holds and what each one weighs. */
  configure(capacity: number, grams: number) {
    this.grams = grams
    this.fruit = Array.from({ length: capacity }, () => ({ state: 'off', t: 0 }))
    this.poses = Array.from({ length: capacity }, () => ({ y: 0, s: 0, squash: 0 }))
    this.snap(0)
  }

  get capacity() {
    return this.fruit.length
  }

  /** Fruit that are on the pan or on their way down. */
  get present() {
    let n = 0
    for (const f of this.fruit) if (f.state === 'falling' || f.state === 'landed') n++
    return n
  }

  get landed() {
    let n = 0
    for (const f of this.fruit) if (f.state === 'landed') n++
    return n
  }

  /** Kilograms the needle is aiming at. */
  get kg() {
    return (this.landed * this.grams) / 1000
  }

  get active() {
    const settled = Math.abs(this.velocity) < 0.5 && Math.abs(this.kg * DEG_PER_KG - this.angle) < 0.05
    return !settled || this.fruit.some(f => f.state === 'falling' || f.state === 'leaving' || (f.state === 'landed' && f.t < SETTLE)) || this.present !== this.target
  }

  /** Puts `count` fruit on the pan at rest, with the needle settled. */
  snap(count: number) {
    this.target = count
    this.fruit.forEach((f, i) => {
      f.state = i < count ? 'landed' : 'off'
      f.t = SETTLE
    })
    this.angle = this.kg * DEG_PER_KG
    this.velocity = 0
  }

  step(dt: number) {
    this.nextDrop = Math.max(0, this.nextDrop - dt)
    // Fewer wanted: the newest fruit on the pan hop off first, all at once.
    let present = this.present
    for (let i = this.fruit.length - 1; i >= 0 && present > this.target; i--) {
      const f = this.fruit[i]
      if (f.state === 'falling' || f.state === 'landed') {
        f.state = 'leaving'
        f.t = 0
        present--
      }
    }
    // More wanted: drop the next free place, one per GAP.
    if (present < this.target && this.nextDrop <= 0) {
      const i = this.fruit.findIndex(f => f.state === 'off')
      if (i >= 0) {
        this.fruit[i].state = this.reduced ? 'landed' : 'falling'
        this.fruit[i].t = this.reduced ? SETTLE : 0
        this.nextDrop = GAP
      }
    }
    for (const f of this.fruit) {
      f.t += dt
      if (f.state === 'falling' && f.t >= FALL) {
        f.state = 'landed'
        f.t -= FALL
        this.velocity += KICK
      } else if (f.state === 'leaving' && f.t >= HOP) {
        f.state = 'off'
        f.t = 0
      }
    }
    // The needle follows the weight that has landed.
    const target = this.kg * DEG_PER_KG
    if (this.reduced) {
      this.angle += (target - this.angle) * Math.min(1, dt * 10)
      this.velocity = 0
    } else {
      const sub = 4
      for (let k = 0; k < sub; k++) {
        const h = dt / sub
        const a = K * (target - this.angle) - C * this.velocity
        this.velocity += a * h
        this.angle += this.velocity * h
      }
    }
  }

  get dip() {
    return Math.max(0, (this.angle / DEG_PER_KG) * DIP_PER_KG)
  }

  pose(): FruitPose[] {
    this.fruit.forEach((f, i) => {
      const p = this.poses[i]
      p.squash = 0
      if (f.state === 'off') {
        p.s = 0
        p.y = 0
      } else if (f.state === 'falling') {
        p.s = 1
        p.y = Math.max(0, FALL_FROM - 0.5 * G * f.t * f.t)
        // Stretch a little as it falls fastest.
        p.squash = -0.08 * (f.t / FALL)
      } else if (f.state === 'landed') {
        p.s = 1
        const u = Math.min(1, f.t / SETTLE)
        // Squash on impact, then a small rebound that dies away.
        p.squash = 0.16 * Math.exp(-u * 5) * Math.cos(u * Math.PI * 2.2)
        p.y = 0.02 * Math.max(0, Math.sin(u * Math.PI * 1.2)) * (1 - u)
      } else {
        // Hop up and shrink away.
        const u = Math.min(1, f.t / HOP)
        p.y = Math.sin(u * Math.PI * 0.75) * 0.22
        p.s = 1 - u * u
      }
    })
    return this.poses
  }
}

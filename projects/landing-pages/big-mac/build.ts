/** The Big Mac's nine layers and how they separate. Lengths are metres in the burger's own space. */
export type LayerId = 'crown' | 'patty-high' | 'pickles' | 'dressing-high' | 'club' | 'patty-low' | 'cheese' | 'dressing-low' | 'heel'
export type AssetName = 'crown' | 'patty' | 'pickles' | 'dressing' | 'club' | 'cheese' | 'heel'

export type Layer = {
  id: LayerId
  asset: AssetName
  /** Bottom of the piece (the flat middle for the cheese) in the assembled burger. */
  rest: number
  /** Bottom of the piece with all nine layers apart and lifted clear of the box. */
  apart: number
  /** Height of the piece above its origin, at full size. */
  height: number
  /** Horizontal radius, used to anchor its label on the silhouette. */
  radius: number
  /** Turn about the vertical axis, so repeated pieces do not look stamped. */
  yaw: number
  /** Lettuce compresses under the weight of the layers above it. */
  squash?: boolean
}

/** Top to bottom, as the stack is read. */
export const LAYERS: Layer[] = [
  { id: 'crown', asset: 'crown', rest: 0.0576, apart: 0.219, height: 0.035, radius: 0.0575, yaw: 0 },
  { id: 'patty-high', asset: 'patty', rest: 0.0520, apart: 0.202, height: 0.006, radius: 0.0497, yaw: 73 },
  { id: 'pickles', asset: 'pickles', rest: 0.0468, apart: 0.185, height: 0.0062, radius: 0.0325, yaw: 0 },
  { id: 'dressing-high', asset: 'dressing', rest: 0.0416, apart: 0.165, height: 0.009, radius: 0.0475, yaw: 137, squash: true },
  { id: 'club', asset: 'club', rest: 0.0302, apart: 0.139, height: 0.012, radius: 0.055, yaw: 0 },
  { id: 'patty-low', asset: 'patty', rest: 0.0245, apart: 0.119, height: 0.006, radius: 0.0497, yaw: 0 },
  { id: 'cheese', asset: 'cheese', rest: 0.0228, apart: 0.106, height: 0.002, radius: 0.059, yaw: 0 },
  { id: 'dressing-low', asset: 'dressing', rest: 0.0172, apart: 0.086, height: 0.009, radius: 0.0475, yaw: 0, squash: true },
  { id: 'heel', asset: 'heel', rest: 0, apart: 0.057, height: 0.018, radius: 0.055, yaw: 0 },
]

/** The whole burger is scaled so the assembled stack fits under the closed lid. */
export const BURGER_SCALE = 0.93
export const REST_SQUASH = 0.72
const DEEP_SQUASH = 0.66
/** Each gap starts opening this much later than the one above it, top down. */
const STAGGER = 0.07
const WINDOW = 0.42
/** The heel and everything on it lift clear of the box walls in the second half. */
const LIFT_START = 0.5
/** Extra space above and below the focused layer, so it can grow without touching its neighbours. */
const DETAIL_GAP = 0.009
const TILT = 4

const clamp01 = (v: number) => Math.min(1, Math.max(0, v))
/**
 * How a gap opens over its window. It eases into the fully open pose, but has full speed at the
 * closed end: when the stack falls, a layer is still moving fast as it lands on the one below,
 * instead of easing gently to a stop. That is what reads as weight.
 */
const settle = (t: number) => { const c = clamp01(t); return c * (2 - c) }

const heel = LAYERS[LAYERS.length - 1]
/**
 * How much each gap grows from rest to apart, beyond the lettuce below it springing back to
 * full height. Gap k sits between layer k and layer k + 1.
 */
const GROWTH = LAYERS.slice(0, -1).map((layer, k) => {
  const below = LAYERS[k + 1]
  const springBack = below.squash ? below.height * (1 - REST_SQUASH) : 0
  return (layer.apart - below.apart) - (layer.rest - below.rest) - springBack
})

export type Pose = { y: number; squash: number; tilt: number }

/** How far gap k has opened at progress p. */
export function gapOpen(k: number, p: number) {
  return settle((p - k * STAGGER) / WINDOW)
}

/**
 * Every layer's pose at explode progress p. `room[i]` (0 to 1) gives layer i a little extra space
 * above and below, for the detail view. Positions accumulate from the heel up, so gaps never go negative.
 */
export function pose(p: number, room: readonly number[] = []): Pose[] {
  const inside = clamp01(p)
  const stretch = Math.max(0, p - 1)
  const press = clamp01(-p / 0.05)
  const lift = settle((inside - LIFT_START) / (1 - LIFT_START)) * (heel.apart - heel.rest) * (1 + stretch)
  const poses: Pose[] = new Array(LAYERS.length)
  let y = heel.rest + lift
  for (let i = LAYERS.length - 1; i >= 0; i--) {
    const layer = LAYERS[i]
    if (i < LAYERS.length - 1) {
      const k = i
      const below = LAYERS[i + 1]
      const belowPose = poses[i + 1]
      // Rest spacing, plus the lettuce below springing back (or pressing flatter), plus the gap.
      const restGap = layer.rest - below.rest
      const springBack = below.squash ? below.height * (belowPose.squash - REST_SQUASH) : 0
      y = belowPose.y + restGap + springBack + GROWTH[k] * (gapOpen(k, inside) + stretch)
      y += DETAIL_GAP * Math.max(room[i] ?? 0, room[i + 1] ?? 0)
    }
    const opened = i > 0 ? gapOpen(i - 1, inside) : 1
    const squash = layer.squash ? REST_SQUASH + (1 - REST_SQUASH) * opened - (REST_SQUASH - DEEP_SQUASH) * press : 1
    const tilt = i < LAYERS.length - 1 ? TILT * gapOpen(i, inside) : TILT * settle((inside - LIFT_START) / (1 - LIFT_START))
    poses[i] = { y, squash, tilt }
  }
  return poses
}

/** Top of the crown at progress p, in burger space. */
export function crownTop(p: number) {
  return pose(p)[0].y + LAYERS[0].height
}

export const indexOf = (id: LayerId) => LAYERS.findIndex(layer => layer.id === id)

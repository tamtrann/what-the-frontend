import type { IngredientId } from './content'

/** A point in the master photo's pixels (4096 × 2560). */
export type Pt = { x: number; y: number }

/** The centre of the broth: the die-cut and the dolly both aim here. */
export const BOWL: Pt = { x: 2440, y: 1650 }

/** The broth's surface, where steam leaves the bowl. */
export const BROTH = { cx: 2430, cy: 1630, rx: 560, ry: 150 }

/**
 * The sun's edge on the tray. It starts at the foot of the wall under the window and travels toward
 * the camera and slightly left as the shade rises (`n` is its unit direction). `length` carries it past
 * the tray's front-left corner, so a raised shade lights the whole tray.
 */
export const SWEEP = {
  start: { x: 3100, y: 1250 },
  n: { x: -0.35, y: 0.937 },
  length: 2400,
  /** Penumbra width in master pixels. */
  feather: 240,
}

/** The window's light bloom, centred on the hole. */
export const BLOOM: Pt = { x: 3410, y: 660 }

/**
 * Depth of each plane in metres from the lens, for the rack focus. The menu card is held at 0.35 m;
 * the bowl sits at 0.75 m.
 */
export const DEPTH = { paper: 0.35, tray: 0.75, cabin: 0.95, sky: Infinity }

/** How much each plane follows the dolly (1 = the tray). The difference is the parallax. */
export const PARALLAX = { sky: 0.12, cabin: 0.6, tray: 1 }

/** Pins in master pixels, authored on the lit photo. */
export const PINS: Record<IngredientId, Pt> = {
  broth: { x: 3000, y: 1700 },
  beef: { x: 2085, y: 1715 },
  noodles: { x: 2070, y: 1862 },
  herbs: { x: 2640, y: 1575 },
  lime: { x: 3420, y: 2045 },
}

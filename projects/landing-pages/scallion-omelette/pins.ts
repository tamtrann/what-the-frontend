import type { DishId } from './content'

/** A point on a dish photo as a fraction of its square frame (0–1 across and down). */
export type Pin = { u: number; v: number }

/**
 * Pins are authored on the photos themselves: pixel positions on a 600 px preview of each
 * recentred dish. They belong with the photos, so content supplies only the labels, in this order.
 */
const P = 600
const pin = ([x, y]: [number, number]): Pin => ({ u: x / P, v: y / P })

export const PINS: Record<DishId, Pin[]> = {
  // Egg body, a scallion piece, the lacy crisp edge on the left.
  'scallion-omelette': [[250, 380], [302, 243], [116, 300]].map(p => pin(p as [number, number])),
  // Pork belly slices, the shrimp paste, a chilli slice, the lime wedge, a pickled eggplant.
  'boiled-pork': [[228, 420], [298, 152], [330, 172], [380, 146], [462, 288]].map(p => pin(p as [number, number])),
  // A spinach leaf, a shrimp, a cluster of minced pork, clear broth by the left rim.
  'spinach-soup': [[265, 318], [305, 251], [226, 262], [136, 326]].map(p => pin(p as [number, number])),
  // The rice, the pot's glazed rim.
  'rice-pot': [[300, 300], [166, 300]].map(p => pin(p as [number, number])),
}

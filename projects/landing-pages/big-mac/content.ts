import type { LayerId } from './build'
import type { Hint } from './hero'

export type Price = { amount: number; currency: 'VND' | 'USD' }

export type Content = {
  brand: string
  name: [string, string]
  description: string
  /** Shown only when verified; the slot keeps its width either way. */
  price: Price | null
  layers: Record<LayerId, { name: string; short: string; note: string }>
  menuUrl: string
}

export const CONTENT: Content = {
  brand: 'McDonald’s',
  name: ['Big', 'Mac'],
  description: 'Nine layers, three buns and two beef patties, with an extra bun in the middle that splits it into two halves.',
  price: null,
  layers: {
    crown: { name: 'Sesame crown', short: 'Crown', note: 'The domed top bun, glazed and scattered with sesame.' },
    'patty-high': { name: 'Beef patty', short: 'Patty', note: 'The upper of the two patties, seared on the grill.' },
    pickles: { name: 'Pickles', short: 'Pickles', note: 'Two slices of dill pickle.' },
    'dressing-high': { name: 'Lettuce, onion and sauce', short: 'Lettuce', note: 'Shredded lettuce and chopped onion on a layer of sauce.' },
    club: { name: 'Middle bun', short: 'Middle bun', note: 'Toasted on both faces. It splits the burger into two halves.' },
    'patty-low': { name: 'Beef patty', short: 'Patty', note: 'The lower patty, resting on the cheese.' },
    cheese: { name: 'Cheese', short: 'Cheese', note: 'One slice, turned so its corners drape over the edge.' },
    'dressing-low': { name: 'Lettuce, onion and sauce', short: 'Lettuce', note: 'The same dressing again, on the heel.' },
    heel: { name: 'Heel', short: 'Heel', note: 'The toasted bottom bun.' },
  },
  menuUrl: 'https://mcdonalds.vn/thuc-don/burger-big-mac-9.html',
}

export const HINTS: Record<Exclude<Hint, ''>, string> = {
  lid: 'Lift the lid',
  lift: 'Drag the crown up',
  turn: 'Drag sideways to turn it',
  tap: 'Tap the middle bun',
}

/** Where a layer sits, counted from both ends. */
export function position(index: number, total: number) {
  const fromTop = index + 1, fromBottom = total - index
  if (fromTop === fromBottom) return `Layer ${fromTop} of ${total} from either end, between the two patties.`
  return `Layer ${fromTop} of ${total} from the top, ${fromBottom} from the bottom.`
}

export function formatPrice(price: Price) {
  return price.currency === 'VND'
    ? new Intl.NumberFormat('en-US').format(price.amount) + ' ₫'
    : '$' + price.amount.toFixed(2)
}

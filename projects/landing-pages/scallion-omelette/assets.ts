import type { DishId } from './content'

/**
 * Photographs are picked up from `assets/` as soon as they exist, so the page runs on labelled
 * placeholders until `prep-assets.mjs` has written them. Every file is optional.
 */
const files = import.meta.glob<string>('./assets/*.webp', { eager: true, query: '?url', import: 'default' })
const manifests = import.meta.glob<Manifest>('./assets/manifest.json', { eager: true, import: 'default' })

type Manifest = { placeholder?: boolean; frameCm?: number }

const manifest: Manifest = manifests['./assets/manifest.json'] ?? { placeholder: true }
const file = (name: string): string | null => files[`./assets/${name}`] ?? null

export const ART = {
  placeholder: manifest.placeholder !== false,
  /** Every dish photo is recentred on a square that represents this many centimetres of table. */
  frameCm: manifest.frameCm ?? 32,
  table: file('table-wood.webp'),
  tablePhone: file('table-wood-phone.webp'),
  dish: (id: DishId) => file(`dish-${id}.webp`),
  /** A sharper copy for the detail view and its loupe. */
  dishHi: (id: DishId) => file(`dish-${id}-hi.webp`) ?? file(`dish-${id}.webp`),
}

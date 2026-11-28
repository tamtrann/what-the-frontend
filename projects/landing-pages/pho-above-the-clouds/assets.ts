/**
 * Photographs are picked up from `assets/` as soon as they exist, so the page runs on labelled
 * placeholders until `prep-assets.mjs` has written them. Every file is optional.
 */
const files = import.meta.glob<string>('./assets/*.webp', { eager: true, query: '?url', import: 'default' })
const manifests = import.meta.glob<Manifest>('./assets/manifest.json', { eager: true, import: 'default' })

type Box = { x0: number; y0: number; x1: number; y1: number }
type Manifest = {
  placeholder?: boolean
  source?: { w: number; h: number }
  aperture?: Box
  shade?: Box
  closeup?: { x: number; y: number; w: number; h: number }
}

const manifest: Manifest = manifests['./assets/manifest.json'] ?? { placeholder: true }
const file = (name: string): string | null => files[`./assets/${name}`] ?? null

export const ART = {
  placeholder: manifest.placeholder !== false,
  /** Every layer is placed in the master photo's pixels. */
  source: manifest.source ?? { w: 4096, h: 2560 },
  /** The window hole in the cabin wall. */
  aperture: manifest.aperture ?? { x0: 2911, y0: 90, x1: 3906, y1: 1234 },
  /** The lowered shade's panel, slightly larger than the hole. */
  shadeBox: manifest.shade ?? { x0: 2905, y0: 84, x1: 3912, y1: 1240 },
  /** The full-resolution crop the loupe reads from. */
  closeupBox: manifest.closeup ?? { x: 1600, y: 1150, w: 2300, h: 1150 },
  sky: file('sky.webp'),
  shade: file('shade.webp'),
  cabinDim: file('cabin-dim.webp'),
  cabinSun: file('cabin-sun.webp'),
  trayDim: file('tray-dim.webp'),
  traySun: file('tray-sun.webp'),
  steam: [file('steam-1.webp'), file('steam-2.webp'), file('steam-3.webp')].filter((s): s is string => !!s),
  paper: file('paper.webp'),
  closeup: file('closeup.webp'),
}

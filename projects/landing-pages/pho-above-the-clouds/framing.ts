import { BOWL, type Pt } from './layout'

/** The part of the master photo to fill the stage with, and where the bowl lands when dollied in. */
export type Framing = {
  region: { x: number; y: number; w: number; h: number }
  /** Bowl position in the detail view, as fractions of the stage. */
  target: Pt
  zoom: number
  /** Blur in px, at a 1440 px wide frame, for one dioptre of defocus. */
  blurPerDioptre: number
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t

/**
 * Scale (CSS px per master pixel) and offset of a plane that follows the dolly by `k`. The photo
 * covers the stage around `region`; dollying scales every plane about the bowl, the near planes more,
 * and carries the bowl to `target`.
 */
export function planeAt(W: number, H: number, f: Framing, k: number, dolly: number) {
  const r = f.region
  const s0 = Math.max(W / r.w, H / r.h)
  const ox = W / 2 - (r.x + r.w / 2) * s0, oy = H / 2 - (r.y + r.h / 2) * s0
  const m = 1 + (f.zoom - 1) * k * dolly
  const s = s0 * m
  const fx = lerp(ox + BOWL.x * s0, f.target.x * W, dolly), fy = lerp(oy + BOWL.y * s0, f.target.y * H, dolly)
  return { s, s0, x: fx - BOWL.x * s, y: fy - BOWL.y * s }
}

export const DESKTOP_FRAMING: Framing = {
  region: { x: 0, y: 0, w: 4096, h: 2560 },
  target: { x: 0.63, y: 0.57 },
  zoom: 1.4,
  blurPerDioptre: 9,
}

export const PHONE_FRAMING: Framing = {
  region: { x: 1640, y: 130, w: 2370, h: 2430 },
  target: { x: 0.5, y: 0.56 },
  zoom: 1.6,
  blurPerDioptre: 7,
}

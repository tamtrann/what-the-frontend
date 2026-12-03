/**
 * Trimmed from the lookdev rig. There is no post chain, so a colour background is a plain clear that
 * skips tone mapping: pass the CSS colour as is, never the rig's compensated colour.
 */

export type Tier = 'full' | 'phone'

export function pickTier(): Tier {
  const coarse = window.matchMedia('(pointer: coarse)').matches
  return coarse || Math.min(window.innerWidth, window.innerHeight) < 600 ? 'phone' : 'full'
}

export const EXPOSURE = 1.08

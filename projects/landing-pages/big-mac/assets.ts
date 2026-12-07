import type { FileName } from './scene'

const files = import.meta.glob<string>('./assets/*.glb', { eager: true, query: '?url', import: 'default' })
const stills = import.meta.glob<string>('./assets/fallback.webp', { eager: true, query: '?url', import: 'default' })

/** URLs of the compressed GLBs, by file name. */
export const MODELS = Object.fromEntries(
  Object.entries(files).map(([path, url]) => [path.slice('./assets/'.length, -'.glb'.length), url]),
) as Record<FileName, string>

/** A still rendered from the real scene, shown only when WebGL is unavailable. */
export const FALLBACK: string | undefined = Object.values(stills)[0]

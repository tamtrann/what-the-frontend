const files = import.meta.glob<string>('./assets/*.glb', { eager: true, query: '?url', import: 'default' })

/** URL of a file in ./assets, by its name. */
export function asset(name: string): string {
  const url = files[`./assets/${name}`]
  if (!url) throw new Error(`Missing asset: ${name}`)
  return url
}

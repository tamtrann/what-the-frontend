/** Line icons drawn on a 24 px grid with a 1.8 px round stroke. */

const PATHS = {
  search: 'M10.5 4a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13Zm9.5 16-4.8-4.8',
  bell: 'M6 16.5V11a6 6 0 1 1 12 0v5.5l1.5 2h-15Zm4 3.5a2 2 0 0 0 4 0',
  home: 'M4 11.5 12 4l8 7.5V20h-5.5v-5h-5v5H4Z',
  grid: 'M4.5 4.5h6v6h-6Zm9 0h6v6h-6Zm-9 9h6v6h-6Zm9 0h6v6h-6Z',
  receipt: 'M6 3.5h12v17l-2-1.4-2 1.4-2-1.4-2 1.4-2-1.4-2 1.4ZM9 8h6m-6 4h6',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 8.5c.8-3.6 3.6-5.5 7-5.5s6.2 1.9 7 5.5',
  pin: 'M12 21s-6.5-6-6.5-11a6.5 6.5 0 1 1 13 0c0 5-6.5 11-6.5 11Zm0-8.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z',
  back: 'M15 5 8 12l7 7',
  chevron: 'm7 10 5 5 5-5',
  star: 'm12 3.8 2.5 5.1 5.6.8-4 3.9.9 5.6-5-2.6-5 2.6.9-5.6-4-3.9 5.6-.8Z',
  clock: 'M12 20.5a8.5 8.5 0 1 0 0-17 8.5 8.5 0 0 0 0 17ZM12 7.5V12l3 2',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  basket: 'M3.5 9.5h17l-1.7 9.2a2 2 0 0 1-2 1.8H7.2a2 2 0 0 1-2-1.8ZM8 9.5 11 4m5 5.5L13 4',
  tag: 'M3.5 12.5V4.5h8l9 9-8 8ZM8 8.5h.01',
  leaf: 'M5 19c0-8 5-13 14-14 0 9-5 14-13 14Zm0 0 7-7',
  trash: 'M5 7h14M10 7V4.5h4V7m-7 0 .8 12.5h8.4L17 7',
  check: 'm5.5 12.5 4 4 9-9',
} as const

export type IconName = keyof typeof PATHS

export function Icon({ name, size = 22, fill = false }: { name: IconName; size?: number; fill?: boolean }) {
  return (
    <svg className="bhx-icon" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" fill={fill ? 'currentColor' : 'none'}
      stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
      <path d={PATHS[name]} />
    </svg>
  )
}

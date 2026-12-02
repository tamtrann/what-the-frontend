/** Original line icons on a 24-unit grid. */
const PATHS = {
  search: 'M11 4a7 7 0 1 1 0 14 7 7 0 0 1 0-14Zm9 16-4.2-4.2',
  menu: 'M4 7h16M4 12h16M4 17h16',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 8c1.2-3.3 3.8-5 7-5s5.8 1.7 7 5',
  star: 'M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8-5.2-2.8-5.2 2.8 1-5.8L3.5 9.7l5.9-.8L12 3.5Z',
  share: 'M12 4v11M7.5 8.5 12 4l4.5 4.5M5 13v5.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V13',
  heart: 'M12 19.5s-7.5-4.6-7.5-10A4.2 4.2 0 0 1 12 6.8a4.2 4.2 0 0 1 7.5 2.7c0 5.4-7.5 10-7.5 10Z',
  turnLeft: 'M9 6H5V2M5.4 6A8 8 0 1 1 4 12',
  turnRight: 'M15 6h4V2M18.6 6A8 8 0 1 0 20 12',
  wallsUp: 'M4 20V9l8-5 8 5v11M4 20h16M9 20v-6h6v6',
  wallsDown: 'M4 20v-4h16v4M4 20h16M4 13l8-5 8 5',
  upstairs: 'M4 19h4v-4h4v-4h4V7h4',
  ground: 'M4 19h16M7 19v-5h10v5',
  bed: 'M3 18v-8m0 5h18v3m0-3v-3a2 2 0 0 0-2-2h-8v5M6.5 12.5a1.5 1.5 0 1 0 0-.01',
  kitchen: 'M5 20V10h14v10M5 14h14M9 6h6M12 6V4',
  wifi: 'M4 9.5a12 12 0 0 1 16 0M7 12.8a7.5 7.5 0 0 1 10 0M10 16a3 3 0 0 1 4 0M12 19h.01',
  desk: 'M3 9h18M5 9v10M19 9v10M14 9v5h5M8 6h4',
  check: 'M5 12.5 10 17 19 7',
  pool: 'M3 17c2 0 2-1.5 4.5-1.5S9.5 17 12 17s2-1.5 4.5-1.5S18.5 17 21 17M8 14V5.5a1.5 1.5 0 0 1 3 0M14 14V5.5a1.5 1.5 0 0 1 3 0M8 8h6M8 11h6',
} as const

export type IconName = keyof typeof PATHS

export function Icon({ name, size = 20, stroke = 2 }: { name: IconName; size?: number; stroke?: number }) {
  return (
    <svg className="wd-icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  )
}

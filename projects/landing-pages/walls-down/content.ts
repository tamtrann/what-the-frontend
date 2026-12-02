/**
 * Everything the page says, plus the sample listing. Studio can pass another content set (for example
 * the Vietnamese take copy) with the same shape.
 */

export type RoomId = 'main' | 'bed2' | 'living' | 'bath' | 'pool'
export type NeedId = 'bed' | 'kitchen' | 'wifi' | 'desk' | 'pool'
export type Floor = 'upper' | 'ground'

export type Content = {
  locale: string
  currency: string
  brand: string
  search: { where: string; when: string; who: string }
  host: string
  menu: string
  title: string
  meta: string
  rating: number
  reviews: string
  share: string
  save: string
  tools: { label: string; rotateLeft: string; rotateRight: string; wallsUp: string; wallsDown: string; upstairs: string; ground: string }
  chip: { home: string; floor: Record<Floor, string> }
  rooms: { id: RoomId; name: string; floor: Floor | 'lot' }[]
  roomsLabel: string
  night: string
  checkIn: string
  checkOut: string
  /** The week shown in the date strip: day of month and weekday label. */
  week: { day: number; label: string }[]
  month: string
  needsTitle: string
  needsCount: (met: number, total: number) => string
  needs: { id: NeedId; label: string; met: string; room: RoomId }[]
  notChecked: string
  nights: (n: number) => string
  stay: string
  cleaning: string
  service: string
  total: string
  check: string
  reserve: string
  /** The button once the dates are reserved. */
  booked: string
  /** The note under it then, with the reserved dates, such as "Fri 11 – Mon 14 Dec". */
  confirmed: (dates: string) => string
  notCharged: string
  /** Sample prices, per night and fees. */
  nightly: number
  cleaningFee: number
  serviceRate: number
  credit: string
}

export const CONTENT: Content = {
  locale: 'en-US',
  currency: 'VND',
  brand: 'Airbnb',
  search: { where: 'Vũng Tàu', when: 'Dec 11–14', who: '2 guests' },
  host: 'Become a host',
  menu: 'Menu',
  title: 'Garden pool villa near Back Beach',
  meta: 'Entire villa · 2 bedrooms · 3 beds · 2 baths',
  rating: 4.93,
  reviews: '128 reviews',
  share: 'Share',
  save: 'Save',
  tools: { label: 'View', rotateLeft: 'Turn left', rotateRight: 'Turn right', wallsUp: 'Walls up', wallsDown: 'Walls down', upstairs: 'Upstairs', ground: 'Ground' },
  chip: { home: 'Whole home', floor: { upper: 'Upstairs', ground: 'Ground floor' } },
  rooms: [
    { id: 'main', name: 'Main bedroom', floor: 'upper' },
    { id: 'bed2', name: 'Bedroom 2', floor: 'upper' },
    { id: 'living', name: 'Kitchen & living', floor: 'ground' },
    { id: 'bath', name: 'Bath', floor: 'upper' },
    { id: 'pool', name: 'Pool & deck', floor: 'lot' },
  ],
  roomsLabel: 'Rooms',
  night: 'night',
  checkIn: 'Check-in',
  checkOut: 'Checkout',
  week: [
    { day: 9, label: 'Wed' }, { day: 10, label: 'Thu' }, { day: 11, label: 'Fri' }, { day: 12, label: 'Sat' },
    { day: 13, label: 'Sun' }, { day: 14, label: 'Mon' }, { day: 15, label: 'Tue' },
  ],
  month: 'Dec',
  needsTitle: 'Trip needs · 2 guests',
  needsCount: (met, total) => `${met} of ${total}`,
  needs: [
    { id: 'bed', label: 'Bed', met: 'Queen bed', room: 'main' },
    { id: 'kitchen', label: 'Kitchen', met: 'Full kitchen', room: 'living' },
    { id: 'wifi', label: 'Wi‑Fi', met: '500 Mbps', room: 'living' },
    { id: 'desk', label: 'Desk', met: 'By the window', room: 'main' },
  ],
  notChecked: 'Not checked',
  nights: n => `${n} night${n === 1 ? '' : 's'}`,
  stay: 'Stay',
  cleaning: 'Cleaning fee',
  service: 'Service fee',
  total: 'Total',
  check: 'Check availability',
  reserve: 'Reserve',
  booked: 'Reserved',
  confirmed: dates => `Confirmed · ${dates}`,
  notCharged: "You won't be charged yet",
  nightly: 3_200_000,
  cleaningFee: 450_000,
  serviceRate: 0.141,
  credit: 'Independent redesign concept by What the Frontend. Style inspired by The Sims build mode. Not affiliated with Airbnb, Electronic Arts or Maxis. Sample prices.',
}

const formats = new Map<string, Intl.NumberFormat>()

/** Money in the content's locale; formatters are cached, since the total rolls every frame. */
export function formatMoney(value: number, c: Content) {
  const key = `${c.locale}|${c.currency}`
  let f = formats.get(key)
  if (!f) formats.set(key, (f = new Intl.NumberFormat(c.locale, { style: 'currency', currency: c.currency, maximumFractionDigits: 0 })))
  return f.format(Math.round(value))
}

/** The price breakdown for a stay of `nights`. */
export function priceOf(c: Content, nights: number) {
  const stay = c.nightly * nights
  const cleaning = nights ? c.cleaningFee : 0
  const service = Math.round((stay * c.serviceRate) / 100) * 100
  return { stay, cleaning, service, total: stay + cleaning + service }
}

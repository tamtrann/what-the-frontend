/**
 * Sample catalogue for an independent Bách Hóa Xanh redesign concept. Prices, origins and ratings
 * are sample data, not the store's real listings.
 */

export type ProductId = 'mangosteen' | 'mango' | 'dragonfruit' | 'pomelo' | 'bokchoy' | 'tilapia' | 'eggs'
export type CategoryId = string

/** Loose fruit sold by weight: grams per fruit and the fruit counts the three weight cards offer. */
export type Weighed = { each: number; counts: [number, number, number] }

export type Product = {
  id: ProductId
  name: string
  /** Shown under the name on cards. */
  origin: string
  category: CategoryId
  /** Price of one kilogram, or of one pack when `unit` is a pack. */
  price: number
  unit: 'kg' | 'pack'
  /** Present when the product opens on the scale. */
  weighed?: Weighed
  /** How a pack reads in the basket. */
  pack?: string
  rating?: { score: number; count: string }
  /** Card tint behind the printed product. */
  tint: string
}

export type Category = { id: CategoryId; name: string; product: ProductId; tint: string; products: ProductId[] }

export type Content = {
  brand: string
  greeting: string
  question: string
  deliverTo: string
  search: string
  categories: Category[]
  /** Best sellers on the home screen before a category is picked. */
  bestSellers: ProductId[]
  products: Record<ProductId, Product>
  banner: { kicker: string; title: string; note: string; action: string; product: ProductId }
  basket: {
    title: string
    lines: { product: ProductId; kg?: number; qty: number }[]
    delivery: number
    promo: string
    apply: string
    checkout: string
    empty: string
  }
  detail: { extrasTitle: string; extras: ProductId[]; add: string; inBasket: string; perKg: string; back: string; weight: string }
  order: { title: string; note: string; steps: { label: string; time: string }[]; track: string }
  labels: {
    seeAll: string
    bestSellers: string
    categoryHeading: (name: string) => string
    subtotal: string
    delivery: string
    total: string
    minutes: string
    /** Weight card note for `count` fruit; `about` when the fruit are small and vary. */
    fruit: (count: number, about: boolean) => string
    grams: (grams: number) => string
  }
  /** Navigation and control labels, including the ones only screen readers hear. */
  ui: { main: string; home: string; categories: string; orders: string; account: string; notifications: string; fewer: string; more: string; addNamed: (name: string) => string }
  credit: string
  locale: string
}

export const CONTENT: Content = {
  brand: 'Bách hoá XANH',
  greeting: 'Hello, Lan',
  question: 'What are we cooking tonight?',
  deliverTo: 'Deliver to District 3',
  search: 'Search fruit, vegetables, fish…',
  categories: [
    { id: 'fruit', name: 'Fruit', product: 'mango', tint: '#FCEFD2', products: ['mangosteen', 'mango', 'dragonfruit', 'pomelo'] },
    { id: 'vegetables', name: 'Vegetables', product: 'bokchoy', tint: '#E3F1DC', products: ['bokchoy'] },
    { id: 'meat-fish', name: 'Meat and fish', product: 'tilapia', tint: '#FBE3DE', products: ['tilapia'] },
    { id: 'eggs', name: 'Eggs', product: 'eggs', tint: '#F4EBDD', products: ['eggs'] },
  ],
  bestSellers: ['mangosteen', 'bokchoy', 'tilapia', 'eggs'],
  products: {
    mangosteen: { id: 'mangosteen', name: 'Mangosteen', origin: 'Lái Thiêu orchard', category: 'fruit', price: 69000, unit: 'kg', weighed: { each: 100, counts: [5, 10, 20] }, rating: { score: 4.8, count: '2.2k' }, tint: '#F3ECF3' },
    mango: { id: 'mango', name: 'Hòa Lộc mango', origin: 'Tiền Giang', category: 'fruit', price: 85000, unit: 'kg', weighed: { each: 400, counts: [1, 2, 4] }, rating: { score: 4.7, count: '1.6k' }, tint: '#FCF1DA' },
    dragonfruit: { id: 'dragonfruit', name: 'Dragon fruit', origin: 'Bình Thuận', category: 'fruit', price: 32000, unit: 'kg', weighed: { each: 500, counts: [1, 2, 4] }, rating: { score: 4.6, count: '980' }, tint: '#FBE7EE' },
    pomelo: { id: 'pomelo', name: 'Green-skin pomelo', origin: 'Bến Tre', category: 'fruit', price: 45000, unit: 'kg', weighed: { each: 1200, counts: [1, 2, 3] }, rating: { score: 4.8, count: '1.1k' }, tint: '#E8F3DE' },
    bokchoy: { id: 'bokchoy', name: 'Bok choy', origin: 'Đà Lạt farm', category: 'vegetables', price: 14000, unit: 'pack', pack: '300 g', tint: '#E5F2E0' },
    tilapia: { id: 'tilapia', name: 'Red tilapia', origin: 'Fresh today', category: 'meat-fish', price: 79000, unit: 'kg', pack: 'About 800 g', tint: '#FBE8E4' },
    eggs: { id: 'eggs', name: 'Free-range eggs', origin: 'Farm fresh', category: 'eggs', price: 33000, unit: 'pack', pack: 'Pack of 10', tint: '#F6EEE2' },
  },
  banner: { kicker: 'Fresh this week', title: 'Green-skin pomelo\nup to 30% off', note: 'Sample offer', action: 'Shop now', product: 'pomelo' },
  basket: {
    title: 'Basket',
    lines: [
      { product: 'bokchoy', qty: 1 },
      { product: 'eggs', qty: 1 },
    ],
    delivery: 15000,
    promo: 'Promo code',
    apply: 'Apply',
    checkout: 'Checkout',
    empty: 'Your basket is empty',
  },
  detail: {
    extrasTitle: 'Add extras',
    extras: ['dragonfruit', 'mango', 'mangosteen'],
    add: 'Add to basket',
    inBasket: 'In basket',
    perKg: '/kg',
    back: 'Back',
    weight: 'Weight',
  },
  order: {
    title: 'Order placed',
    note: 'Sample order · arriving in about 2 hours',
    steps: [
      { label: 'Order accepted', time: '17:20' },
      { label: 'Packing groceries', time: '17:35' },
      { label: 'Out for delivery', time: '18:40' },
      { label: 'Delivered', time: '19:15' },
    ],
    track: 'Track order',
  },
  labels: {
    seeAll: 'See all',
    bestSellers: 'Best sellers',
    categoryHeading: name => `Best-selling ${name.toLowerCase()}`,
    subtotal: 'Subtotal',
    delivery: 'Delivery',
    total: 'Total',
    minutes: '2 h delivery',
    fruit: (count, about) => `${about ? 'about ' : ''}${count} fruit`,
    grams: grams => (grams < 1000 ? `${grams} g` : `${+(grams / 1000).toFixed(1)} kg`),
  },
  ui: {
    main: 'Main',
    home: 'Home',
    categories: 'Categories',
    orders: 'Orders',
    account: 'Account',
    notifications: 'Notifications',
    fewer: 'Fewer',
    more: 'More',
    addNamed: name => `Add ${name}`,
  },
  credit: 'Independent redesign concept by What the Frontend, adapted from "Grocery App Design" by Tajrin Nahar on Dribbble. Not affiliated with Bách Hóa Xanh. Sample prices.',
  locale: 'en-US',
}

/** The three weight cards of a weighed product. */
export function weightsOf(product: Product, content: Content = CONTENT) {
  const w = product.weighed
  if (!w) return []
  return w.counts.map(count => ({
    count,
    kg: (count * w.each) / 1000,
    label: content.labels.grams(count * w.each),
    note: content.labels.fruit(count, w.each < 300),
  }))
}

/** A basket line's price and its small label. */
export function lineOf(line: Content['basket']['lines'][number], content: Content = CONTENT) {
  const p = content.products[line.product]
  const price = line.kg ? Math.round((p.price * line.kg) / 100) * 100 : p.unit === 'kg' ? Math.round(p.price * 0.8) : p.price
  const label = line.kg ? content.labels.grams(Math.round(line.kg * 1000)) : p.pack ?? ''
  return { price: price * line.qty, label }
}

export function formatVnd(value: number, locale = CONTENT.locale) {
  return new Intl.NumberFormat(locale, { style: 'currency', currency: 'VND', maximumFractionDigits: 0 }).format(value)
}

export type DishId = 'scallion-omelette' | 'boiled-pork' | 'spinach-soup' | 'rice-pot'

export type Dish = {
  id: DishId
  /** The name, one entry per authored line, so the type block keeps the same shape in every state. */
  name: string[]
  price: number
  alt: string
  /** Real footprint across, in centimetres; every dish composites at the same scale. */
  sizeCm: number
  /** Height above the table, which sets the length of the cast shadow. */
  heightCm: number
  /** Ingredient labels, in the same order as the dish's pins in `pins.ts`. */
  ingredients: string[]
}

export type Extra = { name: string; price: number }

export type Content = {
  /** BCP 47 locale for number formatting and the page `lang`. */
  locale: string
  initial: DishId
  /** Menu order: top left, top right, bottom left, bottom right. */
  dishes: Dish[]
  extras: Extra[]
  copy: {
    brand: string
    nav: { label: string; menu: string; address: string; hours: string }
    moreMenu: string
    ingredientsCta: string
    close: string
    next: string
    prev: string
    ingredientsNote: string
    extrasTitle: string
    currencyLong: string
    credit: string
    placeholderBadge: string
    aria: {
      dishList: string
      dish: (name: string, price: string) => string
      detail: (name: string) => string
      ingredients: string
    }
  }
}

/**
 * English sample content. Prices as recorded on a customer’s bill dated 26 May 2025.
 * The recording supplies its own copy and venue name through the `content` prop.
 */
export const DEFAULT_CONTENT: Content = {
  locale: 'en-US',
  initial: 'scallion-omelette',
  dishes: [
    { id: 'scallion-omelette', name: ['Scallion', 'omelette'], price: 110_000, alt: 'A round golden omelette with chopped scallions on an ivory plate',
      sizeCm: 26, heightCm: 2.5, ingredients: ['Egg', 'Scallion', 'Crisp fried edge'] },
    { id: 'boiled-pork', name: ['Boiled pork,', 'eggplant, shrimp paste'], price: 150_000, alt: 'Sliced boiled pork belly beside pickled eggplant and a saucer of shrimp paste',
      sizeCm: 26, heightCm: 3, ingredients: ['Pork belly', 'Shrimp paste', 'Chilli', 'Lime', 'Pickled eggplant'] },
    { id: 'spinach-soup', name: ['Malabar spinach', 'soup'], price: 140_000, alt: 'A bowl of green Malabar spinach soup with shrimp and minced pork',
      sizeCm: 22, heightCm: 7, ingredients: ['Malabar spinach', 'Shrimp', 'Minced pork', 'Broth'] },
    { id: 'rice-pot', name: ['Pot of rice'], price: 35_000, alt: 'A small glazed pot of steamed white rice',
      sizeCm: 16, heightCm: 9, ingredients: ['Steamed rice', 'Glazed clay pot'] },
  ],
  extras: [
    { name: 'Herbal sâm drink', price: 28_000 },
    { name: 'Kumquat tea', price: 39_000 },
    { name: 'Cold towel', price: 5_000 },
  ],
  copy: {
    brand: 'Countryside Rice House',
    nav: { label: 'Main', menu: 'Menu', address: 'Address', hours: 'Hours' },
    moreMenu: 'See the full menu',
    ingredientsCta: 'See the ingredients',
    close: 'Close',
    next: 'Next dish',
    prev: 'Previous dish',
    ingredientsNote: 'Ingredients as pictured in this design concept.',
    extrasTitle: 'Drinks and towel',
    currencyLong: 'VND',
    credit: 'Independent design concept by What the Frontend.',
    placeholderBadge: 'Placeholder assets · photos pending',
    aria: {
      dishList: 'Dishes',
      dish: (name, price) => `${name}, ${price}`,
      detail: name => `Ingredients of ${name}`,
      ingredients: 'Ingredients',
    },
  },
}

export function formatNumber(value: number, locale: string) {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(value)
}

export const dishName = (dish: Dish) => dish.name.join(' ')

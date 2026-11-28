export type IngredientId = 'broth' | 'beef' | 'noodles' | 'herbs' | 'lime'

export type Ingredient = {
  id: IngredientId
  /** The row in the list and the label on the loupe. */
  name: string
  /** One line under the list while this ingredient is in the loupe. */
  note: string
}

export type Content = {
  locale: string
  brand: string
  copy: {
    nav: { label: string; dining: string; cabins: string; routes: string }
    /** The closed menu's cover. `\n` starts a new line. */
    coverKicker: string
    coverTitle: string
    coverFoot: string
    /** Over the cabin wall before the menu opens. */
    introKicker: string
    openMenu: string
    /** The open page. */
    kicker: string
    title: string
    dek: string
    routes: string
    listTitle: string
    inspect: string
    back: string
    shadeHint: string
    footnote: string
    asPictured: string
    credit: string
    placeholderBadge: string
    aria: {
      shade: string
      cover: string
      ingredients: string
    }
  }
  ingredients: Ingredient[]
}

export const DEFAULT_CONTENT: Content = {
  locale: 'en',
  brand: 'Vietnam Airlines',
  copy: {
    nav: { label: 'Business Class', dining: 'Dining', cabins: 'Cabins', routes: 'Routes' },
    coverKicker: 'Business Class',
    coverTitle: 'Breakfast\nabove the clouds',
    coverFoot: 'Today’s menu',
    introKicker: 'Business Class breakfast',
    openMenu: 'Open the menu',
    kicker: 'Business Class breakfast',
    title: 'Phở bò',
    dek: 'Beef phở, served at breakfast above the clouds.',
    routes: 'On selected routes to Europe, Australia, Japan and South Korea',
    listTitle: 'In the bowl',
    inspect: 'Look inside the bowl',
    back: 'Back to the window',
    shadeHint: 'Raise the shade',
    footnote: 'Menus vary by route, season and aircraft.',
    asPictured: 'Ingredients as pictured in this concept.',
    credit: 'Independent design concept by What the Frontend. Not affiliated with Vietnam Airlines.',
    placeholderBadge: 'Placeholder art',
    aria: {
      shade: 'Window shade',
      cover: 'Breakfast menu cover',
      ingredients: 'What is in the bowl',
    },
  },
  ingredients: [
    { id: 'broth', name: 'Clear broth', note: 'A clear beef broth, glinting with fat in the morning sun.' },
    { id: 'beef', name: 'Beef', note: 'Rare slices that finish cooking in the hot broth, with tender brisket.' },
    { id: 'noodles', name: 'Rice noodles', note: 'Flat, soft rice noodles under the surface.' },
    { id: 'herbs', name: 'Scallion & coriander', note: 'Sliced scallion, fresh coriander and white onion on top.' },
    { id: 'lime', name: 'Lime & chilli', note: 'On the side, to sharpen the broth to taste.' },
  ],
}

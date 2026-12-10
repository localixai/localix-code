/**
 * The four places Localix Code is in, a closed set (LS-TYPE-4), and what the welcome says of
 * each: its name, its place in a word or two, where to get it, and
 * the first step it shows when it is the place the welcome opens in. Words only: the pictures
 * are `pictures.tsx`. The host names its product (`Slots.here`); nothing here asks which host
 * runs the page.
 */

export const PRODUCTS = ['desktop', 'vscode', 'chrome', 'mobile'] as const
export type Product = (typeof PRODUCTS)[number]

/** The first step of the welcome, in the product it opens in. */
interface HereStep {
  readonly title: string
  /** One short line under the title; the rest is one step away, in the product. */
  readonly lead: string
}

export interface ProductFace {
  readonly name: string
  /** Where it runs, in a word or two: the title of its card. */
  readonly place: string
  /** Where to get it. */
  readonly url: string
  readonly here: HereStep
}

const FACES: { readonly [P in Product]: ProductFace } = {
  desktop: {
    name: 'Localix Code',
    place: 'macOS and Linux',
    url: 'https://code.localix.ai',
    here: {
      title: 'Welcome to Localix Code',
      lead: 'A work session per task: the chat beside its terminals, files and Git.',
    },
  },
  vscode: {
    name: 'Localix Code for VS Code',
    place: 'VS Code',
    url: 'https://marketplace.visualstudio.com/items?itemName=localix.code',
    here: {
      title: 'Your agents beside your code',
      lead: 'Chat with your agents, with what the editor knows about your project.',
    },
  },
  chrome: {
    name: 'Localix Code for Chrome',
    place: 'Chrome',
    url: 'https://code.localix.ai/docs/chrome',
    here: {
      title: 'Your agents beside any page',
      lead: 'Ask about the page, or let the agent work in it while you watch.',
    },
  },
  mobile: {
    name: 'Localix Code for Android',
    place: 'Android',
    url: 'https://code.localix.ai/docs/phone',
    here: {
      title: 'Your agents on your phone',
      lead: 'Follow their work and answer their questions, wherever you are.',
    },
  },
}

export function productFace(product: Product): ProductFace {
  return FACES[product]
}

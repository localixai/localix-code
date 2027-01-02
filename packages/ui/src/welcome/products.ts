/**
 * The four places Localix Code is in, a closed set (LS-TYPE-4), and what the welcome says of
 * each: its name, its place in a word or two and where to get it, for the welcome's cards; the
 * pictures are `pictures.tsx`. An extension names itself (`Slots.here`) and has the welcome in its
 * panel; a window has it over itself (`workspace/window-asks.tsx`). Nothing here asks which host runs the page.
 */

export const PRODUCTS = ['desktop', 'vscode', 'chrome', 'mobile'] as const
export type Product = (typeof PRODUCTS)[number]

/** The places that are a panel of another program: each names itself to the ui (`Slots.here`). */
export const WELCOMED = ['vscode', 'chrome'] as const
export type Welcomed = (typeof WELCOMED)[number]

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
}

const FACES: { readonly [P in Product]: ProductFace } = {
  desktop: { name: 'Localix Code', place: 'macOS and Linux', url: 'https://localix.ai/code' },
  vscode: {
    name: 'Localix Code for VS Code',
    place: 'VS Code',
    url: 'https://marketplace.visualstudio.com/items?itemName=localix.localix-code',
  },
  chrome: {
    name: 'Localix Code for Chrome',
    place: 'Chrome',
    url: 'https://localix.ai/code/docs/chrome',
  },
  mobile: {
    name: 'Localix Code for Android',
    place: 'Android',
    url: 'https://localix.ai/code/docs/phone',
  },
}

const HERE: { readonly [P in Product]: HereStep } = {
  desktop: {
    title: 'Welcome to Localix Code',
    lead: 'Every task gets a session: the agent’s chat beside its terminals, files and changes.',
  },
  vscode: {
    title: 'Your agents beside your code',
    lead: 'Chat with your agents, with what the editor knows about your project.',
  },
  chrome: {
    title: 'Your agents beside any page',
    lead: 'Ask about the page, or let the agent work in it while you watch.',
  },
  mobile: {
    title: 'Your agents on your phone',
    lead: 'Start a chat, answer an agent’s question and follow its work, wherever you are.',
  },
}

export function productFace(product: Product): ProductFace {
  return FACES[product]
}

/** The welcome's first step in `here`. */
export function hereStep(here: Product): HereStep {
  return HERE[here]
}

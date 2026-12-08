/**
 * The four places Localix Code is in, a closed set (LS-TYPE-4), and what the welcome says of
 * each: its name and where it runs, one line, where to get it, and
 * the first step it shows when it is the place the welcome opens in. Words only: the pictures
 * are `pictures.tsx`. The host names its product (`Slots.here`); nothing here asks which host
 * runs the page.
 */

export const PRODUCTS = ['desktop', 'vscode', 'chrome', 'mobile'] as const
export type Product = (typeof PRODUCTS)[number]

/** The first step of the welcome, in the product it opens in. */
interface HereStep {
  readonly title: string
  readonly lead: string
  /** Three short things to try first, in the product's own words. */
  readonly points: readonly [string, string, string]
}

export interface ProductFace {
  readonly name: string
  /** Where it runs, a few words under its name. */
  readonly where: string
  readonly line: string
  /** Where to get it. */
  readonly url: string
  readonly here: HereStep
}

const FACES: { readonly [P in Product]: ProductFace } = {
  desktop: {
    name: 'Localix Code',
    where: 'App for macOS and Linux',
    line: 'A work session per task: the chat, its terminals, files, Git and a board.',
    url: 'https://code.localix.ai',
    here: {
      title: 'Welcome to Localix Code',
      lead: 'Every task gets a work session: the agent’s chat beside its terminals, files and pages.',
      points: [
        'Run as many sessions as you have tasks, each kept apart',
        'Switch sessions and projects in a keystroke',
        'Hand a card on the board to an agent, then review what it did',
      ],
    },
  },
  vscode: {
    name: 'Localix Code for VS Code',
    where: 'VS Code, Cursor, Windsurf',
    line: 'The same chat beside your code, with what the editor knows.',
    url: 'https://marketplace.visualstudio.com/items?itemName=localix.code',
    here: {
      title: 'Your agents beside your code',
      lead: 'Chat with your coding agents here, with what the editor knows about your project.',
      points: [
        'Send a selection, a file or a failed test to the chat in one click',
        'The agent reads problems, definitions and references',
        'The sparkle in Source Control writes the commit message',
      ],
    },
  },
  chrome: {
    name: 'Localix Code for Chrome',
    where: 'Chrome’s side panel',
    line: 'The chat beside any page; your agents’ pages open in your Chrome.',
    url: 'https://code.localix.ai/docs/chrome',
    here: {
      title: 'Your agents beside any page',
      lead: 'Ask about the page you are on, or let the agent work in it while you watch.',
      points: [
        'The page, or what you selected, goes to the chat',
        'The agent reads, fills in forms and clicks when you ask',
        'Alt+L opens this panel on any tab',
      ],
    },
  },
  mobile: {
    name: 'Localix Code for Android',
    where: 'Android phones',
    line: 'Your agents in your pocket, on a server the phone sets up itself.',
    url: 'https://code.localix.ai/docs/phone',
    here: {
      title: 'Your agents on your phone',
      lead: 'Start a chat, answer an agent’s question and follow its work, wherever you are.',
      points: [
        'Set up a server on this phone in one tap',
        'Each project’s chats, files and changes, a swipe away',
        'An agent that asks you something waits for your answer',
      ],
    },
  },
}

export function productFace(product: Product): ProductFace {
  return FACES[product]
}

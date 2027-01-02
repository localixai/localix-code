/**
 * The states the catalogue draws the window over other apps in (`spot-frame.tsx`): what the
 * person asks, what the agent answers, and what other sessions are at by then.
 */
import type { VOICES } from '@localix-code/fixtures'
import type { SpotOpened, SpotTold } from '@localix-code/ui'

import { askStates } from './spot-asks.ts'
import { callStates } from './spot-calls.ts'
import { doneStates } from './spot-done.ts'
import { SAYS } from './spot-looks.ts'
import type { Other } from './spot-others.ts'
import { OTHERS } from './spot-others.ts'
import { SETTINGS } from './spot-settings.ts'

export interface SpotFrame {
  readonly label: string
  readonly told: SpotTold | null
  readonly answer?: string
  readonly busy?: true
  readonly types?: string
  /** What it asks: leave to run a command. */
  readonly asks?: 'run'
  /** Left while its agent works; another session is begun then, and left before its agent is done. */
  readonly leaves?: true
  /** Opened after that. */
  readonly next?: true
  /** Words of the person's own, asked at once. */
  readonly own?: string
  /** Then a session is begun anew, and these are the words asked in it. */
  readonly anew?: string
  /** The sessions are open to choose from. */
  readonly sessions?: true
  /** The person is on a call with its agent: the window is the call's card, or the session itself. */
  readonly calls?: 'card' | 'open'
  /** The agent took a picture on its way. */
  readonly steps?: true
  /** A chat of Localix Code that is in no app asks: that story's own question. */
  readonly other?: Other
  /** What was asked and answered in the chat before. */
  readonly talked?: readonly (readonly [string, string])[]
  /** A picture of the person's own went with what they asked. */
  readonly sent?: true
  /** That picture is pressed. */
  readonly enlarges?: true
  /** The projects are open to choose from. */
  readonly project?: true
  /** The key that calls the window is held: a voice is heard, up to `until` milliseconds of it. */
  readonly speaks?: true
  readonly until?: number
  /** What the computer can hear; its own two languages, where nothing is said. */
  readonly languages?: keyof typeof VOICES
  /** The voice ended by itself. */
  readonly fell?: 'silent' | 'microphone-refused'
}

const NOW = {
  session: null,
  project: '/home/ana/shop',
  folder: '/home/ana/shop',
  harness: null,
  options: [],
}
export const opened = (opening = 1, by: SpotOpened['by'] = 'called'): SpotTold => ({
  kind: 'opened',
  opening,
  by,
  now: NOW,
})

/** What was said in a chat before. */
const TALKED = [
  ['Who rounds the total?', 'The cart does, each line by itself, before they are added.'],
  [
    'Which files is that in?',
    'Three of them:\n\n- `src/cart.ts`\n- `src/total.ts`\n- `src/receipt.ts`',
  ],
] as const

const WHY = 'Why does the total differ?'

/** What an agent is at, as its line says it. */
const WORKING = {
  own: WHY,
  answer: 'I read how the cart and the receipt are summed.',
  busy: true,
} as const

/** Two sessions left while their agents work: the first one's goes on, the second one's is done since. */
const LEFT = {
  told: opened(),
  own: WHY,
  answer: 'The receipt rounds once more.',
  leaves: true,
} as const

const AT = opened()

/** The shop's task as the site shows it over other apps (`scripts/site-moments.ts`): left at work, asking, and answered. */
const SHOP = {
  told: AT,
  own: 'Add a SAVE10 promo code to the cart, with tests',
  answer: 'A code takes its share off the goods alone, so delivery stays free from $30.',
} as const
const SHOP_DONE =
  'Done. The cart takes **SAVE10** now.\n\n- It takes 10% off the goods, never off delivery\n- An unknown code takes nothing off\n\nAll 8 tests pass. Shall I commit it?'

export const STATES: Readonly<Record<string, SpotFrame>> = {
  ...doneStates(AT, TALKED),
  ...callStates(AT),
  ...askStates(AT),
  fresh: { label: 'A new chat', told: AT },
  words: { label: 'Words half written', told: AT, types: 'say that I pay on Friday' },
  listens: { label: 'Listening', told: AT, speaks: true, until: 0 },
  speaks: { label: 'A voice, as it is heard', told: AT, speaks: true },
  'speaks-reply': {
    label: 'A voice, under an answer',
    told: AT,
    own: WHY,
    answer: SAYS,
    speaks: true,
  },
  'speaks-working': {
    label: 'A voice, while the agent works',
    told: AT,
    ...WORKING,
    speaks: true,
    until: 1500,
  },
  'stops-by-voice': {
    label: 'On a call, while the agent works: “stop” is heard',
    told: AT,
    ...WORKING,
    calls: 'open',
    until: 1500,
  },
  'speaks-first': {
    label: 'A voice, with no language yet',
    told: AT,
    speaks: true,
    languages: 'none',
  },
  'speaks-coming': {
    label: 'A voice, its language on its way',
    told: AT,
    speaks: true,
    languages: 'coming',
  },
  'speaks-silent': { label: 'Nothing was heard', told: AT, fell: 'silent' },
  'speaks-refused': {
    label: 'The microphone is not allowed',
    told: AT,
    fell: 'microphone-refused',
  },
  'speaks-refused-reply': {
    label: 'The microphone is not allowed, under an answer',
    told: AT,
    own: WHY,
    answer: SAYS,
    fell: 'microphone-refused',
  },
  working: { label: 'At work', told: AT, ...WORKING },
  reading: {
    label: 'A long answer, read as it comes',
    told: AT,
    own: WHY,
    answer: SAYS,
    busy: true,
  },
  long: {
    label: 'An answer that is taller than the window',
    told: AT,
    own: WHY,
    answer: [SAYS, SAYS, SAYS, SAYS].join('\n\n'),
  },
  whole: {
    label: 'All of the talk, scrolled from its last answer',
    told: AT,
    own: 'And why does the receipt differ from the page?',
    answer: [SAYS, SAYS].join('\n\n'),
    steps: true,
    talked: TALKED,
  },
  'whole-short': {
    label: 'A short answer, under what was said before',
    told: AT,
    own: 'Is there a test of it?',
    answer: 'There is none: the tests of the cart stop before the discount.',
    talked: TALKED,
  },
  project: { label: 'Another project', told: AT, project: true },
  says: { label: 'An answer to read', told: AT, own: WHY, answer: SAYS },
  commands: { label: 'Commands', told: AT, types: '/' },
  again: {
    label: 'The talk goes on in another app',
    told: AT,
    own: WHY,
    answer: SAYS,
    next: true,
  },
  sessions: {
    label: 'The sessions before',
    told: AT,
    own: WHY,
    answer: SAYS,
    anew: 'which tests does the cart have?',
    sessions: true,
  },
  enlarged: {
    label: 'A picture of the talk, large',
    told: AT,
    own: WHY,
    answer: SAYS,
    steps: true,
    enlarges: true,
  },
  'shop-rest': { label: 'The shop, folded at work', ...SHOP, leaves: true, busy: true },
  'shop-news': { label: 'The shop, its question looks out', ...SHOP, leaves: true, asks: 'run' },
  'shop-ask': { label: 'The shop, its question', ...SHOP, busy: true, asks: 'run' },
  'shop-run': { label: 'The shop, at work', ...SHOP, busy: true },
  'shop-done': { label: 'The shop, done', ...SHOP, answer: SHOP_DONE },
  folded: { label: 'Folded: the shelf at the edge of the screen', told: null },
  works: { label: 'Folded as an answer comes', ...LEFT },
  'works-runs': {
    label: 'Folded, and an agent asks for leave',
    ...LEFT,
    asks: 'run',
  },
  'works-open-asks': {
    label: 'Open, and another session asks',
    ...LEFT,
    next: true,
    asks: 'run',
  },
  'other-questions': { ...OTHERS.questions, told: AT },
  'other-runs': { ...OTHERS.runs, told: AT },
  'other-named': { ...OTHERS.named, told: AT },
  'other-link': { ...OTHERS.link, told: AT },
  'other-works': { ...LEFT, ...OTHERS.works },
  'other-open': { ...OTHERS.open, told: AT, own: WHY, answer: SAYS },
}

/** The window's states, then its section of Settings, as the catalogue lists them. */
export const SPOT_FRAMES: readonly (readonly [string, string])[] = Object.entries({
  ...STATES,
  ...SETTINGS,
}).map(([name, { label }]) => [name, label] as const)

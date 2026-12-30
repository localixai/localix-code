/**
 * The states the catalogue draws the window over other apps in (`spot-frame.tsx`): where the person
 * is, what they press, what the agent answers, and what stands in the stack by then.
 */
import type { VOICES } from '@localix-code/fixtures'
import type { Look, SpotTold } from '@localix-code/ui'

import { doneStates } from './spot-done.ts'
import { blank, chosen, FIXED, form, picture, POST, REPLY, SAYS, typed } from './spot-looks.ts'
import type { Other } from './spot-others.ts'
import { OTHERS } from './spot-others.ts'
import { SETTINGS } from './spot-settings.ts'

export interface SpotFrame {
  readonly label: string
  readonly told: SpotTold | null
  /** The button pressed, by its words. */
  readonly press?: string
  readonly answer?: string
  readonly busy?: true
  readonly types?: string
  /** What it asks: a press it may not do unasked, or leave to run a command. */
  readonly asks?: 'press' | 'run'
  /** The row chosen in the line's menu; empty, the menu stands open. */
  readonly more?: string
  /** Left while its agent works, then another app, left before its agent is done. */
  readonly leaves?: Look
  /** Opened in this app after that. */
  readonly next?: Look
  /** Words of the person's own, asked at once. */
  readonly own?: string
  /** Its agent has said that all is done, and still writes. */
  readonly done?: true
  /** Then a session is begun anew, and these are the words asked in it. */
  readonly anew?: string
  /** The sessions are open to choose from. */
  readonly sessions?: true
  /** The text's own Insert is pressed, and no field is there to take it. */
  readonly nowhere?: true
  /** The person talks by voice, and nobody has spoken yet. */
  readonly byVoice?: true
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
export const opened = (at: Look, desk = 1): SpotTold => ({
  kind: 'opened',
  desk,
  from: null,
  asked: true,
  look: at,
  now: NOW,
})

/** What was said in a chat before. */
const TALKED = [
  ['Who is this form for?', 'For the tax office: it registers the company as an employer.'],
  [
    'Which papers does it want?',
    'Three of them:\n\n- the certificate of the company\n- the lease of its office\n- a passport of each director',
  ],
] as const

/** Two apps left while their agents work: the first one's goes on, the second one's is done since. */
const LEFT = {
  told: opened(form),
  press: 'Fill the form',
  answer: 'Filled in.',
  leaves: typed,
} as const

export const STATES: Readonly<Record<string, SpotFrame>> = {
  ...doneStates(opened(form), TALKED),
  typed: { label: 'A typed text', told: opened(typed) },
  blank: { label: 'An empty message', told: opened(blank) },
  form: { label: 'A form', told: opened(form) },
  chosen: { label: 'Words chosen on a page', told: opened(chosen) },
  picture: { label: 'A picture', told: opened(picture) },
  words: { label: 'Words of one’s own', told: opened(typed), types: 'say that I pay on Friday' },
  listens: { label: 'Listening', told: opened(typed), speaks: true, until: 0 },
  speaks: { label: 'A voice, as it is heard', told: opened(typed), speaks: true },
  'speaks-reply': {
    label: 'A voice, under an answer',
    told: opened(form),
    press: 'Summarize',
    answer: SAYS,
    speaks: true,
  },
  'speaks-working': {
    label: 'A voice, while the agent works',
    told: opened(form),
    press: 'Fill the form',
    answer: 'I have the company’s papers, and fill in its name and address.',
    busy: true,
    speaks: true,
    until: 1500,
  },
  'stops-by-voice': {
    label: 'By voice, while the agent works: “stop” is heard',
    told: opened(form),
    press: 'Fill the form',
    answer: 'I have the company’s papers, and fill in its name and address.',
    busy: true,
    byVoice: true,
    until: 1500,
  },
  'speaks-first': {
    label: 'A voice, with no language yet',
    told: opened(typed),
    speaks: true,
    languages: 'none',
  },
  'speaks-coming': {
    label: 'A voice, its language on its way',
    told: opened(typed),
    speaks: true,
    languages: 'coming',
  },
  'speaks-silent': { label: 'Nothing was heard', told: opened(typed), fell: 'silent' },
  'speaks-refused': {
    label: 'The microphone is not allowed',
    told: opened(typed),
    fell: 'microphone-refused',
  },
  'speaks-refused-reply': {
    label: 'The microphone is not allowed, under an answer',
    told: opened(typed),
    press: 'Fix',
    answer: FIXED,
    fell: 'microphone-refused',
  },
  fixing: { label: 'Fixing', told: opened(typed), press: 'Fix', busy: true },
  working: {
    label: 'At work',
    told: opened(form),
    press: 'Fill the form',
    answer: 'I have the company’s papers, and fill in its name and address.',
    busy: true,
  },
  reading: {
    label: 'A long answer, read as it comes',
    told: opened(form),
    press: 'Summarize',
    answer: SAYS,
    busy: true,
  },
  fixed: { label: 'Fixed', told: opened(typed), press: 'Fix', answer: FIXED },
  clean: { label: 'No mistakes found', told: opened(typed), press: 'Fix', answer: 'OK' },
  translated: {
    label: 'Translated',
    told: opened(typed),
    press: 'Translate',
    answer:
      'Recibí la factura ayer, ¡gracias! ¿Me puedes enviar también la segunda? Me gustaría pagar las dos esta semana.',
  },
  long: {
    label: 'An answer that is taller than the window',
    told: opened(form),
    press: 'Summarize',
    answer: [SAYS, SAYS, SAYS, SAYS].join('\n\n'),
  },
  whole: {
    label: 'All of the talk, scrolled from its last answer',
    told: opened(form),
    own: 'And what do they need from us by Friday?',
    answer: [SAYS, SAYS].join('\n\n'),
    steps: true,
    talked: TALKED,
  },
  'whole-short': {
    label: 'A short answer, under what was said before',
    told: opened(form),
    own: 'Is the address right?',
    answer: 'It is: the same one as on the last invoice.',
    talked: TALKED,
  },
  'whole-fixed': {
    label: 'A text for the app, under what was said before',
    told: opened(typed),
    press: 'Fix',
    answer: FIXED,
    talked: TALKED,
  },
  project: { label: 'Another project', told: opened(typed), project: true },
  reply: { label: 'A reply', told: opened(blank), press: 'Reply', answer: REPLY },
  says: { label: 'An answer to read', told: opened(form), press: 'Summarize', answer: SAYS },
  asks: {
    label: 'A press that needs a word',
    told: opened(form),
    press: 'Fill the form',
    answer: 'Everything is filled in but the passport numbers.',
    busy: true,
    asks: 'press',
  },
  more: { label: 'More to do', told: opened(typed), more: '' },
  'more-asked': {
    label: 'More to do, once there is a talk',
    told: opened(form),
    press: 'Summarize',
    answer: SAYS,
    more: '',
  },
  model: { label: 'The model', told: opened(typed), more: 'Model' },
  commands: { label: 'Commands', told: opened(typed), types: '/' },
  again: {
    label: 'The talk goes on in another app',
    told: opened(form),
    press: 'Summarize',
    answer: SAYS,
    next: typed,
  },
  inserts: {
    label: 'Texts for the app among the words of an answer',
    told: opened(form),
    own: 'write a post about the new prices',
    answer: POST,
  },
  'inserts-nowhere': {
    label: 'A text, and no field to put it in',
    told: opened(form),
    own: 'write a post about the new prices',
    answer: POST,
    nowhere: true,
  },
  sessions: {
    label: 'The sessions before',
    told: opened(form),
    press: 'Summarize',
    answer: SAYS,
    anew: 'which papers do they need from us?',
    sessions: true,
  },
  waits: { label: 'By voice, before the first word', told: opened(typed), byVoice: true, until: 0 },
  'waits-reply': {
    label: 'By voice, after an answer',
    told: opened(form),
    press: 'Summarize',
    answer: SAYS,
    byVoice: true,
    until: 0,
  },
  'waits-asks': {
    label: 'By voice, a press that needs a word',
    told: opened(form),
    press: 'Fill the form',
    answer: 'Everything is filled in but the passport numbers.',
    busy: true,
    asks: 'press',
    byVoice: true,
    until: 0,
  },
  enlarged: {
    label: 'A picture of the talk, large',
    told: opened(form),
    press: 'Summarize',
    answer: SAYS,
    steps: true,
    enlarges: true,
  },
  runs: {
    label: 'Leave to run a command',
    told: opened(form),
    press: 'Fill the form',
    busy: true,
    asks: 'run',
  },
  folded: { label: 'Folded, with nothing at work', told: null },
  works: { label: 'Folded, with other sessions', ...LEFT },
  'works-asks-aloud': {
    label: 'By voice, a press asked from another app',
    ...LEFT,
    asks: 'press',
    byVoice: true,
  },
  'works-asks': {
    label: 'A press asked from another app',
    ...LEFT,
    asks: 'press',
  },
  'works-runs': {
    label: 'A command asked from another app',
    ...LEFT,
    asks: 'run',
  },
  'works-open': { label: 'Open, with the stack', ...LEFT, next: blank },
  'works-open-asks': {
    label: 'Open, and another app asks',
    ...LEFT,
    next: blank,
    asks: 'press',
  },
  'other-questions': OTHERS.questions,
  'other-runs': OTHERS.runs,
  'other-link': OTHERS.link,
  'other-works': { ...LEFT, ...OTHERS.works },
  'other-open': {
    ...OTHERS.open,
    told: opened(form),
    press: 'Summarize',
    answer: SAYS,
  },
  'refused-reads': { label: 'No leave to read yet', told: { kind: 'refused', why: 'reads' } },
  'refused-closed': { label: 'Left alone', told: { kind: 'refused', why: 'closed' } },
}

/** The window's states, then its first steps and its section of Settings, as the catalogue lists them. */
export const SPOT_FRAMES: readonly (readonly [string, string])[] = Object.entries({
  ...STATES,
  ...SETTINGS,
}).map(([name, { label }]) => [name, label] as const)

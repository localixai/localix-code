/**
 * The kinds of things a person can be at, and what each is good for: the map the window's buttons
 * are drawn from. A person is at several at once, one inside another (a field, in a form, on a
 * page), and each has its own deeds, the likeliest first; which are at hand is `offers.ts`.
 */
import type { DeedId } from './deeds.ts'
import type { Place } from './place-kinds.ts'

/** Deeds of a kind; `place`: others where the app or the site is for something of its own. */
interface Kind {
  readonly deeds: readonly DeedId[]
  readonly place?: { readonly [P in Place]?: readonly DeedId[] }
}

export const KINDS = {
  // What is chosen goes before what it stands in.
  'chosen-own': {
    deeds: [
      'fix',
      'translate',
      'shorten',
      'improve',
      'simpler',
      'formal',
      'friendly',
      'bullets',
      'longer',
      'explain',
    ],
    place: {
      code: ['explainCode', 'fixCode', 'testCode', 'translate'],
      sheet: ['analyse', 'formula', 'extract'],
    },
  },
  'chosen-read': {
    deeds: [
      'explain',
      'translateRead',
      'summarize',
      'verify',
      'tasks',
      'dates',
      'questions',
      'idea',
    ],
    place: {
      code: ['explainCode', 'fixCode', 'testCode'],
      review: ['review', 'explainCode', 'fixCode'],
      terminal: ['explainError', 'explain', 'shellCommand'],
      chat: ['reply', 'translateRead', 'explain', 'tasks'],
      mail: ['reply', 'summarize', 'translateRead', 'tasks'],
    },
  },
  'chosen-files': { deeds: ['aboutFiles', 'renameFiles', 'sortFiles', 'compare'] },
  'chosen-rows': {
    deeds: ['summarize', 'compare', 'extract', 'tasks'],
    place: {
      sheet: ['analyse', 'extract', 'compare'],
      mail: ['summarize', 'tasks', 'reply'],
      // The page of the settings that is open is a chosen row beside it.
      settings: ['setting', 'explain'],
    },
  },

  // A text of the person's, and an empty place for one.
  'text-typed': {
    deeds: [
      'fix',
      'translate',
      'continue',
      'shorten',
      'improve',
      'simpler',
      'formal',
      'friendly',
      'bullets',
      'longer',
    ],
    place: {
      agent: ['fix', 'improve', 'translate', 'shorten', 'longer', 'bullets'],
      code: ['explainCode', 'fixCode', 'testCode', 'continue'],
      terminal: ['shellCommand', 'explainError'],
      sheet: ['formula', 'analyse'],
    },
  },
  'text-blank': {
    deeds: ['draft', 'outline'],
    place: {
      chat: ['reply'],
      mail: ['reply', 'draft'],
      thread: ['comment', 'reply'],
      review: ['comment', 'review'],
      media: ['comment'],
      code: ['draft', 'explainCode'],
      terminal: ['shellCommand', 'explainError'],
      shop: ['comment', 'draft'],
    },
  },
  'line-typed': {
    deeds: ['fix', 'translate', 'improve'],
    place: {
      chat: ['fix', 'translate', 'continue', 'formal', 'friendly', 'shorten'],
      sheet: ['formula', 'fix'],
    },
  },
  'line-blank': {
    deeds: ['fillField'],
    place: { chat: ['reply'], mail: ['subject', 'fillField'], sheet: ['formula'] },
  },
  search: { deeds: ['query', 'find'], place: { map: ['way', 'query'], settings: ['setting'] } },

  // What is set and not written.
  choice: { deeds: ['choose', 'setValue'] },
  switch: { deeds: ['whatIf', 'choose'] },
  amount: { deeds: ['setValue', 'explain'] },
  date: { deeds: ['setValue'], place: { calendar: ['addEvent', 'setValue'] } },
  colour: { deeds: ['setValue', 'describe'] },
  upload: { deeds: ['attach', 'explain'] },

  // What is pressed.
  button: { deeds: ['whatIf'] },
  link: { deeds: ['openLink', 'whatIf'] },
  menu: { deeds: ['command', 'whatIf'] },
  tab: { deeds: ['summarize', 'whatIf'] },

  // What holds many.
  list: {
    deeds: ['summarize', 'find', 'extract', 'compare'],
    place: {
      files: ['sortFiles', 'find', 'renameFiles'],
      settings: ['setting'],
      tasks: ['tasks', 'summarize', 'find'],
      mail: ['summarize', 'tasks', 'find'],
    },
  },
  table: { deeds: ['analyse', 'extract', 'find'], place: { files: ['sortFiles', 'find'] } },
  cell: { deeds: ['explain', 'analyse'], place: { sheet: ['formula', 'analyse', 'explain'] } },

  // What is read or looked at.
  words: { deeds: ['explain', 'translateRead', 'summarize'] },
  picture: { deeds: ['describe', 'readPicture', 'translateRead'] },
  video: { deeds: ['summarize', 'describe'] },
  maths: { deeds: ['explain', 'latex'] },
  progress: { deeds: ['waits', 'explain'] },

  // What stands round it.
  form: { deeds: ['fillForm', 'checkForm', 'explain'] },
  dialog: { deeds: ['dialog', 'explainError'] },
  page: {
    deeds: [
      'summarize',
      'find',
      'translateRead',
      'extract',
      'dates',
      'questions',
      'verify',
      'idea',
    ],
    place: {
      thread: ['summarize', 'comment', 'idea', 'verify', 'find'],
      review: ['review', 'summarize', 'comment'],
      shop: ['summarize', 'compare', 'verify'],
      media: ['summarize', 'comment', 'translateRead'],
      map: ['way', 'find'],
    },
  },
  window: {
    deeds: ['summarize', 'find', 'command'],
    place: {
      chat: ['reply', 'summarize', 'tasks', 'dates', 'translateRead', 'find', 'idea'],
      mail: ['summarize', 'reply', 'tasks', 'dates', 'translateRead', 'find', 'idea'],
      calendar: ['plan', 'addEvent', 'find'],
      tasks: ['tasks', 'ideas', 'summarize', 'plan'],
      code: ['explainCode', 'fixCode', 'testCode', 'command'],
      terminal: ['shellCommand', 'explainError'],
      files: ['sortFiles', 'find', 'ideas'],
      design: ['describe', 'command', 'readPicture'],
      pictures: ['describe', 'find'],
      media: ['summarize', 'command'],
      map: ['way', 'find'],
      settings: ['setting', 'explain'],
      sheet: ['analyse', 'formula', 'extract'],
      slides: ['improve', 'summarize', 'draft'],
      contacts: ['find', 'extract'],
    },
  },
  /** Nothing of it is known but how it looks. */
  strange: { deeds: ['look', 'offer', 'command'] },
} as const satisfies Record<string, Kind>

export type KindId = keyof typeof KINDS

/** The deeds of a kind in this place. */
export function deedsOf(id: KindId, place: Place | null): readonly DeedId[] {
  const kind: Kind = KINDS[id]
  return (place === null ? undefined : kind.place?.[place]) ?? kind.deeds
}

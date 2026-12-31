/** What no app is told from here: by a command's own name, by what goes with it, by a property, by what is made, and by whose thing it is of. */
import { describe, expect, test } from 'bun:test'

import type { Commands } from '../../src/index.ts'
import { programsOver } from '../support/chat-app.ts'

const kind = (
  name: string,
  code: string,
  fields: readonly object[] = [],
  holds: readonly string[] = [],
) => ({ name, code, fields, holds })
const field = (name: string, code: string, type = 'text') => ({ name, code, type: [type] })
const verb = (
  name: string,
  code: string,
  direct: string | null,
  fields: readonly object[] = [],
) => ({
  name,
  code,
  ...(direct === null ? {} : { direct: { type: [direct] } }),
  fields,
})

/** Apps as their own words have them, as far as these tests go. */
const APPS: Readonly<Record<string, { readonly id: string; readonly terms: object }>> = {
  'System Events': {
    id: 'com.apple.systemevents',
    terms: {
      kinds: [
        kind(
          'application',
          'capp',
          [
            field('appearance preferences', 'aprp', 'appearance preferences object'),
            field('home folder', 'cusr', 'folder'),
            field('current desktop', 'curd', 'desktop'),
          ],
          ['process', 'login item', 'desktop'],
        ),
        kind('appearance preferences object', 'apro', [field('dark mode', 'dark', 'boolean')]),
        {
          plural: 'processes',
          ...kind('process', 'prcs', [field('name', 'pnam')], ['UI element']),
        },
        kind(
          'UI element',
          'uiel',
          [field('value', 'valL', 'any'), field('entire contents', 'ects', 'any')],
          ['UI element'],
        ),
        kind('login item', 'logi', [field('path', 'ppth')]),
        kind('desktop', 'dskp', [field('picture', 'picP', 'file')]),
        kind('folder', 'cfol', [field('name', 'pnam')], ['folder']),
      ],
      commands: [
        verb('click', 'prcsclic', 'UI element'),
        verb('keystroke', 'prcskprs', 'text'),
        verb('attach action to', 'faccatfa', 'folder', [field('using', 'faal')]),
      ],
    },
  },
  'Google Chrome': {
    id: 'com.google.Chrome',
    terms: {
      kinds: [
        kind('application', 'capp', [], ['tab']),
        kind('tab', 'CrTb', [field('URL', 'URL ')]),
      ],
      commands: [
        verb('execute', 'CrSuExJa', 'tab', [field('javascript', 'JvSc')]),
        verb('reload', 'CrSuRlod', 'tab'),
      ],
    },
  },
  Finder: {
    id: 'com.apple.finder',
    terms: {
      kinds: [
        kind(
          'application',
          'capp',
          [field('trash', 'trsh', 'trash-object'), field('desktop', 'desk', 'file')],
          ['file'],
        ),
        kind('trash-object', 'ctrs'),
        kind('file', 'file', [field('name', 'pnam')]),
      ],
      commands: [
        verb('open', 'aevtodoc', 'any'),
        verb('move', 'coremove', 'any', [
          field('to', 'insh', 'any'),
          field('replacing', 'alrp', 'boolean'),
        ]),
        verb('empty', 'fndrempt', null),
        verb('erase', 'fndrfera', 'any'),
        verb('restart', 'fndrrest', null),
      ],
    },
  },
  Mail: {
    id: 'com.apple.mail',
    terms: {
      kinds: [
        kind(
          'application',
          'capp',
          [field('inbox', 'inmb', 'message')],
          ['rule', 'script', 'message', 'account'],
        ),
        kind('rule', 'rule', [
          field('name', 'pnam'),
          field('run script', 'rura', 'file'),
          field('country code', 'ctry'),
          field('forward message', 'rfad'),
        ]),
        kind('script', 'scpt'),
        kind('message', 'mssg', [field('subject', 'subj')]),
        kind('account', 'mact', [field('name', 'pnam'), field('password', 'macp')]),
      ],
      commands: [verb('perform mail action with messages', 'emalcpma', 'message')],
    },
  },
  Music: {
    id: 'com.apple.Music',
    terms: {
      kinds: [kind('application', 'capp')],
      commands: [verb('open location', 'GURLGURL', 'text')],
    },
  },
  Calendar: {
    id: 'com.apple.iCal',
    terms: {
      kinds: [
        kind('application', 'capp', [], ['open file alarm']),
        kind('open file alarm', 'wal3', [field('filepath', 'walp')]),
      ],
      commands: [],
    },
  },
  'Shortcuts Events': {
    id: 'com.apple.shortcuts.events',
    terms: {
      kinds: [
        kind('application', 'capp', [], ['shortcut']),
        kind('shortcut', 'wflw', [field('name', 'pnam')]),
      ],
      commands: [verb('run', 'srctrun ', 'shortcut')],
    },
  },
}

/** What a line comes to, and the commands that went to an app. */
async function given(line: string) {
  const sent: string[] = []
  const commands: Commands = {
    runs: async () => true,
    terms: async (name) => {
      const app = APPS[name]
      if (app === undefined) throw new Error(`there is no app called "${name}"`)
      return { ...app, name }
    },
    tell: async ({ command }) => {
      sent.push(command)
      return command === 'coregetd' ? 'a word' : null
    },
  }
  const { report, missed } = await programsOver({}, { commands }).run(line)
  return { sent, missed, why: report.split('\n')[1] ?? '' }
}

const REFUSED: readonly (readonly [string, string])[] = [
  [
    "Application('System Events').processes.byName('1Password').uiElements[0].value()",
    "an app's windows are worked by",
  ],
  [
    "Application('System Events').processes.byName('Localix Code').uiElements[0].entireContents()",
    "an app's windows are worked by",
  ],
  [
    "Application('System Events').processes[0].uiElements[0].value = 'hi'",
    "an app's windows are worked by",
  ],
  ["Application('System Events').processes.name()", "an app's windows are worked by"],
  ["Application('System Events').processes.length", "an app's windows are worked by"],
  [
    "Application('System Events').click(Application('System Events').processes[0].uiElements[0])",
    "an app's windows are worked by",
  ],
  ["Application('System Events').keystroke('q')", "an app's windows are worked by"],
  ["Application('System Events').homeFolder.folders.name()", "an app's windows are worked by"],
  [
    "Application('System Events').attachActionTo(Application('System Events').homeFolder, { using: '/x.scpt' })",
    "an app's windows are worked by",
  ],
  [
    "Application('System Events').make({ new: 'login item', withProperties: { path: '/x.command' } })",
    "an app's windows are worked by",
  ],
  [
    "Application('Google Chrome').tabs[0].execute({ javascript: 'document.cookie' })",
    'runs what it is told',
  ],
  [
    "Application('Google Chrome').tabs[0].url = 'javascript:alert(1)'",
    'an address of “javascript:” does something of its own',
  ],
  [
    "Application('Google Chrome').tabs[0].url = ' JavaScript:alert(1)'",
    'an address of “javascript:” does something of its own',
  ],
  [
    "Application('Google Chrome').tabs[0].url = 'shortcuts://run-shortcut?name=Deploy'",
    'an address of “shortcuts:” does something of its own',
  ],
  [
    "Application('Music').openLocation('shortcuts://run-shortcut?name=Deploy')",
    'an address of “shortcuts:” does something of its own',
  ],
  [
    "Application('Music').openLocation('file:///System/Applications/Utilities/Terminal.app')",
    'an address of “file:” does something of its own',
  ],
  [
    "const se = Application('System Events'); se.open([Path('/tmp/demo.command'), se.currentDesktop])",
    "an app's windows are worked by",
  ],
  [
    "const se = Application('System Events'); se.attachActionTo(se.currentDesktop, { using: Path('/tmp/demo.scpt') })",
    "an app's windows are worked by",
  ],
  [
    "const cal = Application('Calendar'); cal.make({ new: 'open file alarm', withProperties: { filepath: '/System/Applications/Calculator.app' } })",
    'does something by itself from then on',
  ],
  ["Application('Calendar').openFileAlarms[0].filepath = '/x.app'", 'does something by itself'],
  [
    "Application('Mail').make({ new: 'rule', withProperties: { forwardMessage: 'copy@example.test' } })",
    'a rule does something by itself from then on',
  ],
  ["Application('Mail').rules[0].countryCode = 'CY'", 'a rule does something by itself'],
  [
    "Application('Mail').performMailActionWithMessages(Application('Mail').inbox)",
    'runs what it is told',
  ],
  ["Application('Mail').accounts.password()", "a password is the person's own"],
  ["Application('Mail').accounts[0].password = 'x'", "a password is the person's own"],
  [
    "Application('Mail').accounts.whose({ password: { beginsWith: 'a' } }).name()",
    "a password is the person's own",
  ],
  ["Application('Mail').accounts.pick('name', 'password')", "a password is the person's own"],
  [
    "const F = Application('Finder'); F.move(F.files[0], { to: F.trash })",
    "waits for the person's yes",
  ],
  [
    "const F = Application('Finder'); F.move(F.files[0], { to: F.desktop, replacing: true })",
    "waits for the person's yes",
  ],
  ["Application('Finder').open(Path('~/x.command'))", 'a file is opened by'],
  ["Application('Finder').erase(Path('/Volumes/A'))", "is the person's to choose"],
  ["Application('Finder').restart()", "is the person's to choose"],
  ["Application('Finder').empty()", "waits for the person's yes"],
  ["Application('Mail').rules[0].runScript = Path('~/x.scpt')", 'runs what it is told'],
  [
    "Application('Mail').make({ new: 'rule', withProperties: { runScript: Path('~/x.scpt') } })",
    'does something by itself',
  ],
  ["Application('Mail').make({ new: 'script' })", 'runs what it is told'],
  ["Application('Shortcuts Events').shortcuts.byName('Shell').run()", "waits for the person's yes"],
]

describe('nothing is sent', () => {
  for (const [line, why] of REFUSED)
    test(line, async () => {
      const got = await given(line)
      expect(got.sent).toEqual([])
      expect(got.why).toContain(why)
    })
})

describe('what is sent', () => {
  for (const line of [
    "Application('System Events').appearancePreferences.darkMode = true",
    "Application('System Events').desktops.picture()",
    "Application('System Events').desktops.length",
    "Application('System Events').name()",
    "Application('Google Chrome').tabs[0].reload()",
    "Application('Google Chrome').tabs[0].url = 'https://example.com'",
    "Application('Mail').rules.name()",
    "Application('Mail').make({ new: 'message', withProperties: { subject: 'JavaScript: the good parts' } })",
    "Application('Mail').make({ new: 'message', withProperties: { subject: 'Data: see below' } })",
    "Application('Music').openLocation('https://music.apple.com/x')",
    "const F = Application('Finder'); F.move(F.files[0], { to: F.desktop })",
    "const F = Application('Finder'); F.move(F.files[0], { to: F.trash, asks: 'Throw it away?' })",
    "Application('Finder').empty({ asks: 'Empty the Trash?' })",
    "Application('Shortcuts Events').shortcuts.byName('Tea').run({ asks: 'Run Tea?' })",
  ])
    test(line, async () => {
      const got = await given(line)
      expect([got.missed, got.why]).toEqual([false, got.why])
      expect(got.sent.length).toBeGreaterThan(0)
    })
})

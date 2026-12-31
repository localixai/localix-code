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
        kind('application', 'capp', [], ['file']),
        kind('file', 'file', [field('name', 'pnam')]),
      ],
      commands: [
        verb('open', 'aevtodoc', 'any'),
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
        kind('application', 'capp', [], ['rule', 'script']),
        kind('rule', 'rule', [field('run script', 'rura', 'file'), field('country code', 'ctry')]),
        kind('script', 'scpt'),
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

describe('nothing is sent', () => {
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
      'begins by itself from then on',
    ],
    [
      "Application('Google Chrome').tabs[0].execute({ javascript: 'document.cookie' })",
      'runs what it is told',
    ],
    [
      "Application('Google Chrome').tabs[0].url = 'javascript:alert(1)'",
      'an address that is a program',
    ],
    [
      "Application('Google Chrome').tabs[0].url = ' JavaScript:alert(1)'",
      'an address that is a program',
    ],
    ["Application('Finder').open(Path('~/x.command'))", 'a file is opened by'],
    ["Application('Finder').erase(Path('/Volumes/A'))", "is the person's to choose"],
    ["Application('Finder').restart()", "is the person's to choose"],
    ["Application('Finder').empty()", "waits for the person's yes"],
    ["Application('Mail').rules[0].runScript = Path('~/x.scpt')", 'runs what it is told'],
    [
      "Application('Mail').make({ new: 'rule', withProperties: { runScript: Path('~/x.scpt') } })",
      'runs what it is told',
    ],
    ["Application('Mail').make({ new: 'script' })", 'runs what it is told'],
    [
      "Application('Shortcuts Events').shortcuts.byName('Shell').run()",
      "waits for the person's yes",
    ],
  ]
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
    "Application('Mail').rules[0].countryCode = 'CY'",
    "Application('Finder').empty({ asks: 'Empty the Trash?' })",
    "Application('Shortcuts Events').shortcuts.byName('Tea').run({ asks: 'Run Tea?' })",
  ])
    test(line, async () => {
      const got = await given(line)
      expect([got.missed, got.why]).toEqual([false, got.why])
      expect(got.sent.length).toBeGreaterThan(0)
    })
})

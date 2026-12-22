/**
 * What a person types to find a row, in the six places that search by words: Settings, a long
 * picker, the projects of the sheet of where to work, the models, the project chooser and the
 * computers. In each a row is found when it holds every word, in any order and any case, and an
 * empty query keeps every row. Accents are told apart, but for the project chooser and the
 * computers, where `cafe` finds `Café` too.
 */
import { afterAll, expect, test } from 'bun:test'
import { act } from 'react'
import type { ReactNode } from 'react'
import { createRoot } from 'react-dom/client'

import { EMPTY_STATE } from '@localix-code/view'

import { AbilitiesProvider } from '../src/abilities.tsx'
import type { Catalog, HarnessTab } from '../src/composer/model/model-catalog.ts'
import { rowsFor } from '../src/composer/model/model-rows.ts'
import { filterEntries } from '../src/controls/option-list.tsx'
import { NoFolder } from '../src/home/no-folder.tsx'
import { SettingsNav } from '../src/home/settings-page.tsx'
import { HostProvider } from '../src/host.tsx'
import type { UiHost } from '../src/host.tsx'
import { machineRows, matching } from '../src/machines/machine-rows.ts'
import { SlotsProvider } from '../src/slots.tsx'
import { placesFound } from '../src/workspace/places-parts.tsx'
import { openPage, typeInto } from './support/page.ts'

const page = openPage()
afterAll(() => page.happyDOM.close())

const CAFE = 'Café Build'
const BOX = 'Build Box'
const STUDIO = 'studio'
// The project chooser offers its search from seven projects on.
const NAMES = [CAFE, BOX, STUDIO, 'one', 'two', 'three', 'four']

/** Draws `node` and answers what `rows` reads of it once `query` is typed in its search. */
function typed(node: ReactNode, query: string, rows: string): readonly string[] {
  const element = page.document.createElement('div')
  page.document.body.append(element)
  const root = createRoot(element as unknown as HTMLElement)
  const host = { post: () => undefined } as unknown as UiHost
  act(() =>
    root.render(
      <HostProvider value={host}>
        <AbilitiesProvider value={EMPTY_STATE.host}>
          <SlotsProvider value={{ openProject: () => undefined }}>{node}</SlotsProvider>
        </AbilitiesProvider>
      </HostProvider>,
    ),
  )
  const field = element.querySelector('input[type="search"]') as unknown as HTMLInputElement
  act(() => typeInto(field, query))
  const found = Array.from(element.querySelectorAll(rows)).map((each) => each.textContent ?? '')
  act(() => root.unmount())
  element.remove()
  return found
}

const TAB: HarnessTab = { id: 'h', name: 'Harness', icon: null, available: true, hint: null }
const CATALOG: Catalog = {
  tabs: [TAB],
  entries: NAMES.map((name, at) => ({
    value: `m${at}`,
    name,
    short: name,
    description: null,
    provider: null,
    tab: TAB,
  })),
  current: null,
}
const COMPUTERS = machineRows(
  NAMES.map((name, at) => ({ id: `m${at}`, name, detail: '', way: 'relay' as const })),
  [],
  'm0',
  0,
)
const PROJECTS = NAMES.map((name, at) => ({
  path: `/w/${at}`,
  name,
  pinned: false,
  openedAt: 1,
  repo: true,
}))

/** The names each place shows for a query, and whether it tells accents apart. */
const PLACES: Readonly<
  Record<
    string,
    { readonly find: (query: string) => readonly string[]; readonly accents: 'told' | 'folded' }
  >
> = {
  'a long picker': {
    find: (query) => {
      const entries = NAMES.map((label) => ({ id: `id-${label}`, label }))
      return filterEntries(entries, query).map((each) => each.id.slice('id-'.length))
    },
    accents: 'told',
  },
  'the sheet of where to work': {
    find: (query) =>
      placesFound(PROJECTS, query, (row) => `${row.name} ${row.path}`).rows.map(({ name }) => name),
    accents: 'told',
  },
  'the models': {
    find: (query) => rowsFor(CATALOG, 'h', query, []).models.map(({ name }) => name),
    accents: 'told',
  },
  'the project chooser': {
    find: (query) =>
      typed(<NoFolder projects={PROJECTS} />, query, '.lx-project-chooser-recent .lx-start-line'),
    accents: 'folded',
  },
  'the computers': {
    find: (query) => matching(COMPUTERS, query).map(({ name }) => name),
    accents: 'folded',
  },
}

/** What is typed, and the rows it finds: in every place, or where accents are told and folded. */
const ASKED: readonly (readonly [string, readonly string[], (readonly string[])?])[] = [
  ['', NAMES],
  [' \t ', NAMES],
  ['build', [CAFE, BOX]],
  ['BUILD box', [BOX]],
  ['  box   build ', [BOX]],
  ['box\u00A0build', [BOX]],
  ['ox uil', [BOX]],
  ['STUDIO', [STUDIO]],
  ['studio box', []],
  ['CAFÉ', [CAFE]],
  ['build café', [CAFE]],
  ['cafe', [], [CAFE]],
  // The accent as a letter of its own, as some keyboards send it.
  ['cafe\u0301', [], [CAFE]],
  ['stüdio', [], [STUDIO]],
]

for (const [place, { find, accents }] of Object.entries(PLACES))
  test(`${place} finds a row by every word typed`, () => {
    for (const [query, told, folded = told] of ASKED)
      expect([query, find(query).toSorted()]).toEqual([
        query,
        (accents === 'told' ? told : folded).toSorted(),
      ])
  })

test('Settings finds a section by its name and its words, any order and case', () => {
  for (const [query, sections] of [
    ['light THEME', ['Appearance']],
    ['sign in', ['Localix Account', 'Agents']],
    ['usage quota', ['Plan Usage']],
    ['thème', []],
  ] as const)
    expect([query, typed(<SettingsNav />, query, '.lx-settings-place')]).toEqual([query, sections])
})

test('the models whose name starts with what is typed come first, the rest in their order', () => {
  expect(rowsFor(CATALOG, 'h', 'build', []).models.map(({ name }) => name)).toEqual([BOX, CAFE])
  expect(rowsFor(CATALOG, 'h', ' Build  B', []).models.map(({ name }) => name)).toEqual([BOX, CAFE])
})

/**
 * Which extensions' folders a page may load icons from: those whose manifest contributes an icon
 * theme with an id and a path, whatever else the manifests of the others hold.
 */
import { expect, test } from 'bun:test'

import { standInVscode } from './support/vscode.ts'

const extension = (extensionUri: string, packageJSON: unknown) => ({ extensionUri, packageJSON })
const icons = (iconThemes: unknown) => ({ contributes: { iconThemes } })

standInVscode({
  ColorThemeKind: { Light: 1, Dark: 2, HighContrast: 3, HighContrastLight: 4 },
  extensions: {
    all: [
      extension('good', icons([{ id: 'seti', path: './seti.json' }])),
      extension('one good', icons([null, 'x', { id: 'a' }, { id: 'b', path: './b.json' }])),
      extension('no path', icons([{ id: 'a' }, { id: 1, path: './a.json' }])),
      extension('no list', icons('seti')),
      extension('nothing contributed', { contributes: null }),
      extension('no manifest', null),
    ],
  },
})
const { iconThemeRoots } = await import('../src/icons/icon-themes.ts')

test('a page may load from the extensions that contribute an icon theme, and no other', () => {
  expect(iconThemeRoots() as unknown[]).toEqual(['good', 'one good'])
})

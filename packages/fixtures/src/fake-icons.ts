/**
 * A small hand-made file icon theme for the dev page, so its pictures show the editor's icons:
 * letter glyphs of the page's own font (no font file is loaded) in the hues a theme would use.
 * Folders and files it does not know fall back to the chat's own glyphs.
 */
import type { FileIconDef, FileIconTheme } from '@localix-code/contracts'

const letters = (char: string, color: string): FileIconDef => ({
  kind: 'glyph',
  font: 'dev',
  char,
  color,
  size: '8px',
})

export const FAKE_ICONS: FileIconTheme = {
  fonts: [],
  icons: {
    ts: letters('TS', '#519aba'),
    tsx: letters('TSX', '#519aba'),
    json: letters('{}', '#cbcb41'),
    md: letters('M↓', '#7fa3c4'),
    test: letters('T', '#e37933'),
    sh: letters('$', '#8dc149'),
  },
  file: null,
  folder: null,
  folderOpen: null,
  names: {},
  extensions: { 'test.ts': 'test', json: 'json', md: 'md', sh: 'sh' },
  languages: { typescript: 'ts', typescriptreact: 'tsx' },
  folderNames: {},
}

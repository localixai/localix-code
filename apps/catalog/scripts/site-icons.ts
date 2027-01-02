/** The icon font with only the glyphs a page of the site draws, as the rule that stands in its sheet. */
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const UI = join(import.meta.dirname, '..', '..', '..', 'packages', 'ui', 'package.json')

export function iconsOf(glyphs: string): string {
  const font = createRequire(UI).resolve('@vscode/codicons/dist/codicon.ttf')
  const dir = mkdtempSync(join(tmpdir(), 'site-frames-'))
  try {
    const out = join(dir, 'icons.woff2')
    const codes = [...new Set(glyphs)].map(
      (glyph) => `U+${(glyph.codePointAt(0) ?? 0).toString(16)}`,
    )
    execFileSync('uvx', [
      '--from',
      'fonttools[woff]==4.61.1',
      'pyftsubset',
      font,
      `--unicodes=${codes.join(',')}`,
      '--flavor=woff2',
      `--output-file=${out}`,
    ])
    const data = readFileSync(out).toString('base64')
    return `@font-face{font-family:codicon;src:url(data:font/woff2;base64,${data}) format('woff2')}`
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

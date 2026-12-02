/**
 * Harness icons for the native picker: a quick pick takes an icon only as a file, so each
 * harness's SVG (inert, as the daemon sends it) is tinted to the editor's icon colour for light
 * and dark themes (`tint-svg.ts`), written once to the extension's global storage and reused while
 * its text is the same. Without a file the row uses the generic agent icon.
 */
import { createHash } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import * as vscode from 'vscode'

import type { Log } from '@localix-code/runtime'
import { describeError } from '@localix-code/runtime'
import { ICON_COLORS, tintSvg } from './tint-svg.ts'

const FALLBACK = new vscode.ThemeIcon('hubot')

type Themed = { readonly light: vscode.Uri; readonly dark: vscode.Uri }

export class HarnessIcons {
  private readonly written = new Map<string, Themed>()

  constructor(
    private readonly storage: vscode.Uri,
    private readonly log: Log,
  ) {}

  /** The harness's icon as files per theme, written when its SVG is new; the generic icon otherwise. */
  async icon(id: string, svg: string | null): Promise<Themed | vscode.ThemeIcon> {
    if (svg === null) return FALLBACK
    const hash = createHash('sha256').update(svg).digest('hex').slice(0, 16)
    const key = `${id}:${hash}`
    const known = this.written.get(key)
    if (known !== undefined) return known
    const folder = join(this.storage.fsPath, 'harness-icons')
    const file = (theme: string) => join(folder, `${encodeURIComponent(id)}-${hash}-${theme}.svg`)
    try {
      await mkdir(folder, { recursive: true })
      await writeFile(file('light'), tintSvg(svg, ICON_COLORS.light), 'utf8')
      await writeFile(file('dark'), tintSvg(svg, ICON_COLORS.dark), 'utf8')
    } catch (error) {
      this.log.warn(`harness icon ${id}: ${describeError(error)}`)
      return FALLBACK
    }
    const themed = { light: vscode.Uri.file(file('light')), dark: vscode.Uri.file(file('dark')) }
    this.written.set(key, themed)
    return themed
  }
}

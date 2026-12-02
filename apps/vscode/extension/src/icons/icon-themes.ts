/**
 * The editor's file icon theme for the pages, so context chips and paths show the explorer's
 * icons: the theme named by `workbench.iconTheme` is found among the extensions' contributed
 * icon themes, its JSON (with comments) read once, and turned per page into `FileIconTheme` for
 * the current colour theme kind, with URIs that page may load. Posted after a page's `ready` and to
 * every page when the icon theme or the colour theme changes; null, with the reason logged, when
 * there is no theme or it cannot be read.
 */
import { readFile } from 'node:fs/promises'

import type { HostMessage, ViewId } from '@localix-code/contracts'
import * as vscode from 'vscode'

import type { Log } from '@localix-code/runtime'
import { describeError } from '@localix-code/runtime'
import type { ColorKind } from './icon-theme.ts'
import { iconTheme, themePath } from './icon-theme.ts'
import { parseJsonc } from './jsonc.ts'

const SETTING = 'workbench.iconTheme'

const COLOR_KIND = new Map<vscode.ColorThemeKind, ColorKind>([
  [vscode.ColorThemeKind.Light, 'light'],
  [vscode.ColorThemeKind.Dark, 'dark'],
  [vscode.ColorThemeKind.HighContrast, 'highContrast'],
  [vscode.ColorThemeKind.HighContrastLight, 'highContrastLight'],
])

interface Contributed {
  readonly id: string
  readonly path: string
}

/** An extension's `contributes.iconThemes`, checked: it is another extension's manifest. */
function contributedThemes(extension: vscode.Extension<unknown>): readonly Contributed[] {
  const manifest: unknown = extension.packageJSON
  if (typeof manifest !== 'object' || manifest === null || !('contributes' in manifest)) return []
  const contributes = manifest.contributes
  if (typeof contributes !== 'object' || contributes === null || !('iconThemes' in contributes)) {
    return []
  }
  const list = Array.isArray(contributes.iconThemes) ? (contributes.iconThemes as unknown[]) : []
  return list.flatMap((entry) =>
    typeof entry === 'object' &&
    entry !== null &&
    'id' in entry &&
    'path' in entry &&
    typeof entry.id === 'string' &&
    typeof entry.path === 'string'
      ? [{ id: entry.id, path: entry.path }]
      : [],
  )
}

/** The folders of every extension that contributes an icon theme: pages may load from them. */
export function iconThemeRoots(): vscode.Uri[] {
  return vscode.extensions.all
    .filter((extension) => contributedThemes(extension).length > 0)
    .map((extension) => extension.extensionUri)
}

interface Loaded {
  readonly id: string
  readonly file: string
  readonly json: unknown
}

export interface IconPorts {
  readonly log: Log
  /** An absolute path as a URI the page may load; null when the page is gone. */
  readonly toUri: (view: ViewId, path: string) => string | null
  readonly post: (view: ViewId, message: HostMessage) => void
  readonly readyViews: () => readonly ViewId[]
}

export class IconThemes {
  private loading: Promise<Loaded | null> | null = null

  constructor(private readonly ports: IconPorts) {}

  register(): vscode.Disposable[] {
    return [
      vscode.workspace.onDidChangeConfiguration((change) => {
        if (!change.affectsConfiguration(SETTING)) return
        this.loading = null
        this.broadcast()
      }),
      vscode.window.onDidChangeActiveColorTheme(() => this.broadcast()),
      vscode.extensions.onDidChange(() => {
        this.loading = null
        this.broadcast()
      }),
    ]
  }

  /** Sends one page its theme (after its `ready`). */
  send(view: ViewId): void {
    void this.message(view)
      .then((message) => this.ports.post(view, message))
      .catch((error: unknown) => this.ports.log.warn(`icon theme: ${describeError(error)}`))
  }

  private broadcast(): void {
    for (const view of this.ports.readyViews()) this.send(view)
  }

  private async message(view: ViewId): Promise<HostMessage> {
    this.loading ??= this.load()
    const loaded = await this.loading
    if (loaded === null) return { type: 'icons', theme: null }
    const kind = COLOR_KIND.get(vscode.window.activeColorTheme.kind) ?? 'dark'
    const theme = iconTheme({
      file: loaded.file,
      json: loaded.json,
      kind,
      toUri: (path) => this.ports.toUri(view, path) ?? '',
    })
    if (theme === null) this.ports.log.warn(`icon theme ${loaded.id}: not an icon theme file`)
    return { type: 'icons', theme }
  }

  private async load(): Promise<Loaded | null> {
    const id = vscode.workspace.getConfiguration().get<string | null>(SETTING, null)
    if (id === null || id.length === 0) {
      this.ports.log.info('no file icon theme is set; chips show no file icons')
      return null
    }
    for (const extension of vscode.extensions.all) {
      const found = contributedThemes(extension).find((theme) => theme.id === id)
      if (found === undefined) continue
      const file = themePath(`${extension.extensionUri.fsPath}/package.json`, found.path)
      try {
        const json = parseJsonc(await readFile(file, 'utf8'))
        if (json === null) this.ports.log.warn(`icon theme ${id}: ${file} is not JSON`)
        return json === null ? null : { id, file, json }
      } catch (error) {
        this.ports.log.warn(`icon theme ${id}: reading ${file}: ${describeError(error)}`)
        return null
      }
    }
    this.ports.log.warn(`icon theme ${id}: no extension contributes it`)
    return null
  }
}

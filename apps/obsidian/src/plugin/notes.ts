/**
 * What Obsidian knows of the notes, for the chat: the top of the `@` list (its files and
 * folders, a note by its other names too) and where a `[[link]]` in an answer leads, its heading or
 * block read as lines.
 */
import type { LinkHit, Lines, Suggestion } from '@localix-code/contracts'
import { fileRow, folderRow } from '@localix-code/runtime'
import type { App } from 'obsidian'
import { parseFrontMatterAliases, parseLinktext, resolveSubpath, TFile, TFolder } from 'obsidian'

import { wholePath } from './vault-paths.ts'

const MOST_RECENT = 5
const NOTE_LINK = /^\[\[(.+)\]\]$/
/** A note's file written with the spaces of its name, which no other host reads as a path. */
const SPACED = /^\S.*\s.*\.md$/i

/** What a text of an answer names as a note; undefined for a path like any other. */
const targetOf = (text: string): string | undefined =>
  NOTE_LINK.exec(text)?.[1] ?? (SPACED.test(text) ? text : undefined)

export class Notes {
  constructor(
    private readonly app: App,
    private readonly vault: string,
  ) {}

  /** The top of the `@` list: with nothing typed the files open last, those beside the folders,
   *  and the folders; else every file, a note by its other names too, and every folder. */
  readonly rows = (text: string): readonly Suggestion[] => {
    const { workspace, vault } = this.app
    if (text.trim() !== '') return [...this.files(), ...this.folders(vault.getAllFolders())]
    const root = vault.getRoot().children
    const last = workspace.getLastOpenFiles().slice(0, MOST_RECENT)
    const beside = root.flatMap((each) => (each instanceof TFile ? [each.path] : []))
    return [
      ...[...new Set([...last, ...beside])].map((path) => this.file(path)),
      ...this.folders(root.filter((each) => each instanceof TFolder)),
    ]
  }

  /** Where `[[Note#Heading]]` or `My note.md` leads, found as Obsidian finds it; null when `text`
   *  is neither. */
  link(text: string): LinkHit | null {
    const target = targetOf(text)
    if (target === undefined) return null
    const { path, subpath } = parseLinktext(target)
    const file = this.app.metadataCache.getFirstLinkpathDest(path, '')
    if (file === null) return { text, path: null, lines: null, folder: false }
    return {
      text,
      path: wholePath(this.vault, file.path),
      lines: subpath === '' ? null : this.linesOf(file, subpath),
      folder: false,
    }
  }

  private linesOf(file: TFile, subpath: string): Lines | null {
    const cache = this.app.metadataCache.getFileCache(file)
    const found = cache === null ? null : resolveSubpath(cache, subpath)
    if (found === null) return null
    const start = found.start.line + 1
    return { start, end: start }
  }

  private files(): readonly Suggestion[] {
    return this.app.vault.getFiles().flatMap((file) => {
      const known = this.app.metadataCache.getFileCache(file)?.frontmatter
      const names = parseFrontMatterAliases(known ?? null) ?? []
      const row = this.file(file.path)
      return [row, ...names.map((label) => ({ ...row, label, detail: file.path }))]
    })
  }

  private folders(folders: readonly TFolder[]): readonly Suggestion[] {
    return folders.map(({ path }) => folderRow(wholePath(this.vault, path), path))
  }

  private file(path: string): Suggestion {
    const row = fileRow(wholePath(this.vault, path), path, 'files')
    // Obsidian names a note without its extension.
    return { ...row, label: row.label.replace(/\.md$/, '') }
  }
}

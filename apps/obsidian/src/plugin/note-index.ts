/**
 * The notes' index the agent's tools read (`note-tools.ts`), from Obsidian's own cache: its links,
 * tags and properties are what Obsidian shows, and a rename is its own, so the links follow.
 */
import type { App } from 'obsidian'
import { getAllTags, normalizePath, TFile } from 'obsidian'

import type { NoteIndex } from './note-tools.ts'

const parentOf = (path: string): string => path.split('/').slice(0, -1).join('/')

export function noteIndex(app: App): NoteIndex {
  const { metadataCache, vault, fileManager } = app
  return {
    find: (name) =>
      vault.getFileByPath(normalizePath(name))?.path ??
      metadataCache.getFirstLinkpathDest(name, '')?.path ??
      null,
    links: (path) => ({
      to: Object.keys(metadataCache.resolvedLinks[path] ?? {}),
      from: Object.entries(metadataCache.resolvedLinks).flatMap(([from, to]) =>
        Object.hasOwn(to, path) ? [from] : [],
      ),
      missing: Object.keys(metadataCache.unresolvedLinks[path] ?? {}),
    }),
    notes: () =>
      vault.getMarkdownFiles().map((file) => {
        const cache = metadataCache.getFileCache(file)
        return {
          path: file.path,
          tags: cache === null ? [] : (getAllTags(cache) ?? []),
          properties: { ...cache?.frontmatter },
        }
      }),
    rename: async (from, to) => {
      const file = vault.getAbstractFileByPath(from)
      const path = normalizePath(to)
      if (!(file instanceof TFile)) throw new Error(`no note ${from} in this vault`)
      if (vault.getAbstractFileByPath(path) !== null) throw new Error(`${path} is there already`)
      const folder = parentOf(path)
      if (folder !== '' && vault.getAbstractFileByPath(folder) === null)
        await vault.createFolder(folder)
      await fileManager.renameFile(file, path)
    },
  }
}

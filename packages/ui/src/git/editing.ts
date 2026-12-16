/**
 * A Git panel's editing: the commit message's draft, which lives as long as its project (a late
 * commit may clear only the draft it sent), and whether changes show as a list or a tree.
 */
import { useSyncExternalStore } from 'react'

import { keptSetting } from '../lib/preferences.ts'

class Draft {
  text = ''
  private readonly changes = new Set<() => void>()
  read = () => this.text
  subscribe = (changed: () => void) => {
    this.changes.add(changed)
    return () => this.changes.delete(changed)
  }
  write = (text: string) => {
    this.text = text
    for (const changed of this.changes) changed()
  }
}

const projects = new WeakMap<object, Map<string, Draft>>()

function draftOf(project: object, folder: string) {
  const drafts = projects.get(project) ?? new Map<string, Draft>()
  const draft = drafts.get(folder) ?? new Draft()
  drafts.set(folder, draft)
  projects.set(project, drafts)
  return draft
}

/** Whether the changes show as a flat list, not a tree: the device's, in every window. Never
 *  chosen, a tree on every device, drawn as the Files tree is; the list (each file one row with
 *  its folder under its name) is the branch row's ⋯ away. */
export const gitListMode = keptSetting(
  'localix.git.list',
  (raw) => raw === '1',
  (list) => (list ? '1' : '0'),
)

export function useGitEditing(project: object, folder: string) {
  const draft = draftOf(project, folder)
  const message = useSyncExternalStore(draft.subscribe, draft.read)
  const list = useSyncExternalStore(gitListMode.watch, gitListMode.read)
  const setList = gitListMode.write
  const committed = () => {
    if (draft.read() === message) draft.write('')
  }
  return { message, write: draft.write, list, setList, committed }
}

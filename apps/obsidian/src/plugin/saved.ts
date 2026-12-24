/**
 * What Obsidian keeps of a chat in its workspace file: the page's route and the words not sent.
 * Pictures are left out: the file is written on every change of the layout, and synced.
 */

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

function light(draft: unknown): unknown {
  if (!isObject(draft) || !Array.isArray(draft['parts'])) return draft
  const parts: readonly unknown[] = draft['parts']
  return {
    ...draft,
    parts: parts.filter((part) => !isObject(part) || part['kind'] !== 'image'),
  }
}

export function lightSaved(saved: unknown): unknown {
  if (!isObject(saved) || !isObject(saved['drafts'])) return saved
  const drafts = Object.entries(saved['drafts']).map(([key, draft]): readonly [string, unknown] => [
    key,
    light(draft),
  ])
  return { ...saved, drafts: Object.fromEntries(drafts) }
}

/**
 * What a permission ask says of itself: a short question ("Run this command?") and the whole of
 * what it would do, a command or the files it changes. The chat's card shows both
 * (`dock/permission-ask.tsx`), and a system notice that offers the answer says the same
 * (`workspace/notice-answers.ts`), so what is allowed from either was read whole.
 */
import type { Ask, ItemId, SessionView, ToolItem } from '@localix-code/contracts'

import { KIND_FACES } from './tool-face.ts'

type PermissionAsk = Extract<Ask, { kind: 'permission' }>

/** The call an ask is about; null when it names none, or none the chat holds. */
export function askTool(session: SessionView, id: ItemId | null): ToolItem | null {
  if (id === null) return null
  const item = session.items.find((entry) => entry.id === id)
  return item && 'status' in item ? item : null
}

/** The files a call would change, from its diffs. */
export function changedFiles(tool: ToolItem | null): readonly string[] {
  if (!tool) return []
  return tool.body.flatMap((body) => ('files' in body ? body.files.map((file) => file.path) : []))
}

const LONG_TITLE = 72

/** Whether an ask title is a command or long payload rather than a short question. */
function isPayloadTitle(title: string, detail: string, tool: ToolItem | null): boolean {
  if (title.includes('\n') || title.length > LONG_TITLE) return true
  if (tool?.tool === 'execute' && detail === '' && !title.endsWith('?') && !/^Run\s/i.test(title))
    return true
  return detail !== '' && (title.includes(detail) || detail.includes(title))
}

/** Short question for the card header and the full command/payload for the scrolling body. */
export function askCopy(ask: PermissionAsk, tool: ToolItem | null, detail: string, files: number) {
  const title = ask.title.trim()
  const payload = isPayloadTitle(title, detail, tool)
  if (!title || payload) {
    const face = tool ? KIND_FACES[tool.tool] : null
    const question = face
      ? files > 1
        ? `${face.verb} ${files} ${face.unit}s?`
        : `${face.verb} this ${face.unit}?`
      : 'Allow this?'
    return { title: question, body: detail || (payload ? title : '') }
  }
  return { title, body: detail }
}

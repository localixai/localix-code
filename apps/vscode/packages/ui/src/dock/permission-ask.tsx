/**
 * The agent asks leave to run a tool: what the call is about (its command or path), the files it
 * would change with "Review changes" to see them in the editor's diff view first, and one button
 * per option the agent gave, in its order, each with its number key. Allowing once is the primary.
 */
import type { Ask, Choice, ItemId, SessionView, ToolItem } from '@localix-acp/contracts'

import { Button } from '../controls/button.tsx'
import type { ButtonLook } from '../controls/button.tsx'
import { Icon } from '../icons/icon.tsx'
import { basename, relativeTo } from '../lib/paths.ts'
import { toolSubject } from '../lib/tool-face.ts'
import { useHost } from '../host.tsx'
import { AskFrame } from './ask-frame.tsx'

type PermissionAsk = Extract<Ask, { kind: 'permission' }>

const LOOKS: { readonly [C in Choice]: ButtonLook } = {
  allow_once: 'ink',
  allow_always: 'quiet',
  reject_once: 'quiet',
  reject_always: 'quiet',
}

function findTool(session: SessionView, id: ItemId | null): ToolItem | null {
  if (id === null) return null
  const item = session.items.find((entry) => entry.id === id)
  return item && 'status' in item ? item : null
}

/** The files a call would change, from its diffs. */
function changedFiles(tool: ToolItem | null): readonly string[] {
  if (!tool) return []
  return tool.body.flatMap((body) => ('files' in body ? body.files.map((file) => file.path) : []))
}

function Review({
  session,
  tool,
  files,
}: {
  readonly session: SessionView
  readonly tool: ItemId
  readonly files: readonly string[]
}) {
  const host = useHost()
  const open = (path: string) =>
    host.post({ type: 'diff.open', session: session.id, tools: [tool], path })
  return (
    <div className="lx-ask-files">
      {files.map((path) => (
        <button
          key={path}
          type="button"
          className="lx-place"
          title={path}
          onClick={() => open(path)}
        >
          <Icon name="edit" size={12} />
          {relativeTo(path, session.cwd)}
        </button>
      ))}
    </div>
  )
}

export function PermissionAskCard({
  ask,
  session,
}: {
  readonly ask: PermissionAsk
  readonly session: SessionView
}) {
  const host = useHost()
  const tool = findTool(session, ask.tool)
  const subject = tool ? toolSubject(tool, session.cwd) : ''
  const files = changedFiles(tool)
  const answer = (option: string) =>
    host.post({
      type: 'answer',
      session: session.id,
      ask: ask.id,
      answer: { kind: 'option', option },
    })
  const onKey = (key: string) => {
    const option = ask.options[Number(key) - 1]
    if (!option) return false
    answer(option.id)
    return true
  }
  const review =
    tool && files[0] !== undefined ? (
      <Button
        look="quiet"
        icon="open"
        onClick={() =>
          host.post({
            type: 'diff.open',
            session: session.id,
            tools: [tool.id],
            path: files[0] ?? '',
          })
        }
      >
        {files.length === 1 ? `Review ${basename(files[0] ?? '')}` : 'Review changes'}
      </Button>
    ) : null
  return (
    <AskFrame
      label="Permission"
      title={ask.title}
      onKey={onKey}
      footer={
        <>
          {ask.options.map((option, index) => (
            <Button
              key={option.id}
              look={LOOKS[option.choice]}
              hint={index < 9 ? String(index + 1) : undefined}
              onClick={() => answer(option.id)}
            >
              {option.name}
            </Button>
          ))}
        </>
      }
    >
      {subject && files.length === 0 ? <pre className="lx-ask-subject">{subject}</pre> : null}
      {tool && files.length > 1 ? <Review session={session} tool={tool.id} files={files} /> : null}
      {review ? <div className="lx-ask-review">{review}</div> : null}
    </AskFrame>
  )
}

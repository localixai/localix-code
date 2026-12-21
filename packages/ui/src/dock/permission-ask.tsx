/**
 * The agent asks leave to run a tool. The title says what, in a few words ("Run this command?"
 * when the agent's own title only repeats the command); the command itself, whole and wrapped,
 * or the files it would change (each opens the editor's diff view) stand under it. Then the
 * agent's options, in its order, as a list the keyboard runs (`answer-rows.tsx`): a number picks
 * one, ↑ ↓ move the mark, Enter picks the marked (allowing once, to begin with), Escape refuses
 * once. An option that quotes the command again (allow the commands that start with `…`) quotes
 * only its start, since the command stands whole above it; its whole words stay its name.
 */
import type { Ask, ItemId, SessionView, ToolItem } from '@localix-code/contracts'
import { useState } from 'react'

import { Icon } from '../icons/icon.tsx'
import { basename, relativeTo } from '../lib/paths.ts'
import { KIND_FACES, toolDetail } from '../lib/tool-face.ts'
import { useCan } from '../abilities.tsx'
import { useHost } from '../host.tsx'
import type { AskViewProps } from './ask-frame.tsx'
import { AskFrame } from './ask-frame.tsx'
import { AnswerRows } from './answer-rows.tsx'
import { choiceKey } from './choice-list.tsx'

type PermissionAsk = Extract<Ask, { kind: 'permission' }>
type Option = PermissionAsk['options'][number]

/** Which options refuse: they read quieter, and Escape takes the first. */
const REFUSES: { readonly [C in Option['choice']]: boolean } = {
  allow_once: false,
  allow_always: false,
  reject_once: true,
  reject_always: true,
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

const LONG_TITLE = 72

/** A quoted command in an option's words longer than this is cut to its start. */
const LONG_QUOTE = 32
const QUOTE_START = 24

/** The start of a long command, cut after its last whole word within `QUOTE_START`. */
function quoteStart(code: string): string {
  const head = code.slice(0, QUOTE_START)
  const at = Math.max(...[' ', ',', ';', '|', '&'].map((mark) => head.lastIndexOf(mark)))
  return `${(at > QUOTE_START / 3 ? head.slice(0, at) : head).trimEnd()}…`
}

/** An option's words with each long quoted command cut to its start. */
function optionWords(name: string): string {
  return name.replace(/`([^`]+)`/g, (whole, code: string) =>
    code.length > LONG_QUOTE ? `\`${quoteStart(code)}\`` : whole,
  )
}

/** Whether an ask title is a command or long payload rather than a short question. */
function isPayloadTitle(title: string, detail: string, tool: ToolItem | null): boolean {
  if (title.includes('\n') || title.length > LONG_TITLE) return true
  if (tool?.tool === 'execute' && detail === '' && !title.endsWith('?') && !/^Run\s/i.test(title))
    return true
  return detail !== '' && (title.includes(detail) || detail.includes(title))
}

/** Short question for the card header and the full command/payload for the scrolling body. */
function askCopy(ask: PermissionAsk, tool: ToolItem | null, detail: string, files: number) {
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

function Files(props: { session: SessionView; tool: ItemId; files: readonly string[] }) {
  const { session, tool, files } = props
  const host = useHost()
  const diffs = useCan('diff.open')
  const named = (path: string) => (
    <>
      <span className="lx-ask-file-name">{basename(path)}</span>
      <span className="lx-ask-file-dir">{relativeTo(path, session.cwd)}</span>
    </>
  )
  return (
    <div className="lx-ask-files">
      {files.map((path) =>
        diffs ? (
          <button
            key={path}
            type="button"
            className="lx-ask-file"
            title={`Review ${path}`}
            onClick={() =>
              host.post({ type: 'diff.open', session: session.id, tools: [tool], path })
            }
          >
            <Icon name="diff" size={12} />
            {named(path)}
          </button>
        ) : (
          <div key={path} className="lx-ask-file" title={path}>
            <Icon name="file" size={12} />
            {named(path)}
          </div>
        ),
      )}
    </div>
  )
}

export function PermissionAskCard({ ask, session, place }: AskViewProps<PermissionAsk>) {
  const host = useHost()
  const tool = findTool(session, ask.tool)
  const detail = tool ? toolDetail(tool, session.cwd) : ''
  const files = changedFiles(tool)
  const copy = askCopy(ask, tool, detail, files.length)
  const first = ask.options.findIndex((option) => option.choice === 'allow_once')
  const [marked, setMarked] = useState(Math.max(first, 0))
  const send = (answer: { kind: 'option'; option: string } | { kind: 'cancel' }) =>
    host.post({ type: 'answer', session: session.id, ask: ask.id, answer })
  const answer = (option: Option | undefined) =>
    option && send({ kind: 'option', option: option.id })
  const out = ask.options.find((option) => REFUSES[option.choice])
  return (
    <AskFrame
      place={place}
      label="asks"
      title={copy.title}
      onSubmit={() => answer(ask.options[marked])}
      onRefuse={() => (out ? answer(out) : send({ kind: 'cancel' }))}
      refuseLabel={out?.name ?? 'Refuse'}
      onKey={(key) => {
        const act = choiceKey(key, marked, ask.options.length)
        if (!act) return false
        if ('mark' in act) setMarked(act.mark)
        else answer(ask.options[act.pick])
        return true
      }}
      choices={
        <AnswerRows
          label="Answers"
          role="button"
          rows={ask.options.map((option) => {
            const label = optionWords(option.name)
            return {
              id: option.id,
              label,
              name: label === option.name ? undefined : option.name,
              quiet: REFUSES[option.choice],
            }
          })}
          picked={[]}
          marked={marked}
          setMarked={setMarked}
          pick={(id) => answer(ask.options.find((option) => option.id === id))}
        />
      }
    >
      {copy.body && files.length === 0 ? <pre className="lx-ask-subject">{copy.body}</pre> : null}
      {tool && files.length > 0 ? <Files session={session} tool={tool.id} files={files} /> : null}
    </AskFrame>
  )
}

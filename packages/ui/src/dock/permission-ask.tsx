/**
 * The agent asks leave to run a tool. The title says what, in a few words ("Run this command?"
 * when the agent's own title only repeats the command); the command itself, whole and wrapped,
 * with every other argument of the call by its name, or the files it would change (each opens the
 * editor's diff view) stand under it. Then the agent's options, in its order, as a list the
 * keyboard runs (`answer-rows.tsx`): a number picks one, ↑ ↓ move the mark, Enter picks the marked
 * (allowing once, to begin with), Escape refuses once. An option that quotes the command again
 * (allow the commands that start with `…`) quotes only its start, since the command stands whole
 * above it; its whole words stay its name.
 */
import type { Ask, DiffFile, ItemId, SessionView } from '@localix-code/contracts'
import { useState } from 'react'

import { Icon } from '../icons/icon.tsx'
import { basename, relativeTo } from '../lib/paths.ts'
import { askWords, fileWords, sourceOf } from '../lib/ask-words.ts'
import { useCan } from '../abilities.tsx'
import { useHost } from '../host.tsx'
import type { AskViewProps } from './ask-frame.tsx'
import { AskFrame, useAnswer } from './ask-frame.tsx'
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

function Files(props: { session: SessionView; tool: ItemId; files: readonly DiffFile[] }) {
  const { session, tool, files } = props
  const host = useHost()
  const diffs = useCan('diff.open')
  const named = (file: DiffFile) => {
    const from = sourceOf(file)
    return (
      <>
        {file.op === 'delete' ? <span>delete</span> : null}
        <span className="lx-ask-file-name">{basename(file.path)}</span>
        {from === null ? null : (
          <>
            <span className="lx-ask-file-dir">{relativeTo(from, session.cwd)}</span>
            <span className="lx-ask-file-to">→</span>
          </>
        )}
        <span className="lx-ask-file-dir">{relativeTo(file.path, session.cwd)}</span>
      </>
    )
  }
  return (
    <div className="lx-ask-files">
      {files.map((file) =>
        diffs ? (
          <button
            key={file.path}
            type="button"
            className="lx-ask-file"
            title={`Review ${fileWords(file, null)}`}
            onClick={() =>
              host.post({
                type: 'diff.open',
                session: session.id,
                tools: [tool],
                path: file.path,
              })
            }
          >
            <Icon name="diff" size={12} />
            {named(file)}
          </button>
        ) : (
          <div key={file.path} className="lx-ask-file" title={fileWords(file, null)}>
            <Icon name="file" size={12} />
            {named(file)}
          </div>
        ),
      )}
    </div>
  )
}

export function PermissionAskCard({ ask, session, place }: AskViewProps<PermissionAsk>) {
  const send = useAnswer({ ask, session })
  const { title, body, tool, files } = askWords(session, ask)
  const first = ask.options.findIndex((option) => option.choice === 'allow_once')
  const [marked, setMarked] = useState(Math.max(first, 0))
  const answer = (option: Option | undefined) =>
    option && send({ kind: 'option', option: option.id })
  const out = ask.options.find((option) => REFUSES[option.choice])
  return (
    <AskFrame
      place={place}
      label="asks"
      title={title}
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
      {body ? <pre className="lx-ask-subject">{body}</pre> : null}
      {tool && files.length > 0 ? <Files session={session} tool={tool.id} files={files} /> : null}
    </AskFrame>
  )
}

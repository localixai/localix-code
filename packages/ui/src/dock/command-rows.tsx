/**
 * The commands and tools an agent keeps running after its turn, as rows of the composer's strip
 * (`work-strip.tsx`): each its kind's glyph, what it runs, under it the last line it printed, how
 * long it has run, and Stop where the harness lets it be stopped alone. A row opens its tool call's
 * body under it (a terminal's output, live).
 */
import type { BackgroundWork, Item, SessionView } from '@localix-code/contracts'
import { useState } from 'react'

import { IconButton } from '../controls/button.tsx'
import { Icon } from '../icons/icon.tsx'
import { BACKGROUND, stopWork } from '../lib/subagents.ts'
import { duration } from '../lib/time.ts'
import { saysSomething, toolPurpose } from '../lib/tool-words.ts'
import { useClock } from '../motion/use-clock.ts'
import { useSessionScope } from '../session/session-context.tsx'
import { CopyGlyph } from '../session/items/copy-text.tsx'
import { printed } from '../session/tools/tool-acts.tsx'
import { ToolBody } from '../session/tools/tool-body.tsx'

/** The work listed as commands: everything but subagents, which have rows of their own. */
export const commandsOf = (session: SessionView): readonly BackgroundWork[] =>
  session.background.filter((work) => !BACKGROUND[work.kind].agent)

const toolOf = (work: BackgroundWork, items: readonly Item[]): Item | undefined =>
  items.find((item) => item.id === work.tool)

/** What it is called, and whether that is the command itself: by what the agent says it is for,
 *  else as the agent or its tool call names it, never an empty line. */
export function commandName(
  work: BackgroundWork,
  items: readonly Item[],
): { readonly words: string; readonly code: boolean } {
  const tool = toolOf(work, items)
  const call = tool !== undefined && 'status' in tool ? tool : null
  const purpose = call === null ? null : toolPurpose(call)
  if (purpose !== null) return { words: purpose, code: false }
  const written = work.title.trim() || (call?.title.trim() ?? '')
  return { words: written || BACKGROUND[work.kind].words, code: written !== '' }
}

/** The last line it printed, when that line says anything: a rule of dashes does not. */
export const lastSaid = (work: BackgroundWork): string => {
  const line = work.lastLine?.trim() ?? ''
  return saysSomething(line) ? line : ''
}

function CommandRow(props: {
  readonly work: BackgroundWork
  readonly items: readonly Item[]
  readonly now: number
}) {
  const { work, items, now } = props
  const scope = useSessionScope()
  const [open, setOpen] = useState(false)
  const stop = stopWork(work, scope.id)
  const tool = toolOf(work, items)
  const body = tool && 'status' in tool ? tool : null
  const name = commandName(work, items)
  const last = lastSaid(work)
  const output = open && body ? printed(body) : null
  return (
    <li className="lx-strip-work">
      <div className="lx-strip-row">
        <button
          type="button"
          className="lx-strip-main"
          aria-expanded={body ? open : undefined}
          disabled={!body}
          onClick={() => setOpen((value) => !value)}
        >
          <span className="lx-tool-mark">
            <Icon name={BACKGROUND[work.kind].icon} />
          </span>
          <span className="lx-strip-words">
            <span className={name.code ? 'lx-strip-name lx-strip-mono' : 'lx-strip-name'}>
              {name.words}
            </span>
            {last === '' ? null : <span className="lx-strip-doing lx-strip-mono">{last}</span>}
          </span>
          {work.startedAt === null ? null : (
            <span className="lx-strip-time">{duration(now - work.startedAt)}</span>
          )}
        </button>
        {output === null ? null : <CopyGlyph label="Copy output" text={() => output} />}
        {stop ? (
          <IconButton
            icon="stop"
            label={`Stop ${name.words}`}
            size="sm"
            onClick={() => scope.post(stop)}
          />
        ) : null}
      </div>
      {open && body ? (
        <div className="lx-strip-body">
          <ToolBody tool={body} />
        </div>
      ) : null}
    </li>
  )
}

/** The rows: the time counts here, so a folded strip is not drawn again each second. */
export function CommandRows(props: {
  readonly work: readonly BackgroundWork[]
  readonly items: readonly Item[]
}) {
  const now = useClock(true)
  return props.work.map((one) => (
    <CommandRow key={`${one.kind}:${one.id}`} work={one} items={props.items} now={now} />
  ))
}

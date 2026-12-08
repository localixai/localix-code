/**
 * What the person said: a card at the right, their words as they wrote them (folded past a dozen
 * lines, with Show more), and under it what they attached as the composer's chips: a file or a
 * snippet opens in the editor on a click, a page opens at its address (`sent-opens.ts`), other
 * gathered context opens to show the text that was sent. Until the agent echoes the prompt back it
 * shows a touch lighter.
 */
import type { Intent, PromptPart, UserItem } from '@localix-code/contracts'
import { memo, useState } from 'react'

import { useAbilities } from '../../abilities.tsx'
import { PartChip } from '../../composer/part-chip.tsx'
import { SOURCE_GLYPHS } from '../../composer/ref-face.ts'
import { RefGlyph } from '../../composer/ref-glyph.tsx'
import { messageContext } from '../../lib/vscode-context.ts'
import { Collapse } from '../../motion/collapse.tsx'
import { useSessionScope } from '../session-context.tsx'
import { sentOpens } from './sent-opens.ts'

const FOLD_LINES = 12
const FOLD_CHARS = 900

/** The person's own words: a text part (a snippet or context also has text, and a label). */
const wordsOf = (part: PromptPart): string | null =>
  'text' in part && !('label' in part) ? part.text : null

function textOf(parts: readonly PromptPart[]): string {
  return parts.flatMap((part) => wordsOf(part) ?? []).join('\n\n')
}

function isLong(text: string): boolean {
  return text.length > FOLD_CHARS || text.split('\n').length > FOLD_LINES
}

function Words({ text }: { readonly text: string }) {
  const [open, setOpen] = useState(false)
  if (!isLong(text)) return <div className="lx-user-text">{text}</div>
  return (
    <>
      <div className="lx-user-text" data-folded={open ? undefined : ''}>
        {text}
      </div>
      <button
        type="button"
        className="lx-link-button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {open ? 'Show less' : 'Show more'}
      </button>
    </>
  )
}

type ContextPart = Extract<PromptPart, { kind: 'context' }>

/**
 * Gathered context (problems, a terminal, changes) as a chip that shows what was sent; a page,
 * in a host that has pages (one that reads them), opens it instead.
 */
function ContextChip(props: {
  readonly part: ContextPart
  readonly open: boolean
  readonly toggle: () => void
  readonly post: (intent: Intent) => void
}) {
  const { part, open, toggle, post } = props
  // A host that reads pages has them to show: elsewhere the chip shows what was sent.
  const hasPages = useAbilities().context.includes('page')
  const opens = hasPages ? sentOpens(part) : null
  const press = opens === null ? toggle : () => post(opens)
  const title =
    opens === null
      ? open
        ? 'Hide what was sent'
        : 'Show what was sent'
      : `Open ${part.ref ?? part.label}`
  return (
    <span className="lx-chip">
      <button
        type="button"
        className="lx-chip-main"
        title={title}
        aria-expanded={opens === null ? open : undefined}
        onClick={press}
      >
        <RefGlyph glyph={SOURCE_GLYPHS[part.source]} size={13} />
        <span className="lx-chip-name">{part.label}</span>
      </button>
    </span>
  )
}

const contextOf = (part: PromptPart): ContextPart | null =>
  'source' in part && 'label' in part ? part : null

function Attached({ parts }: { readonly parts: readonly PromptPart[] }) {
  const scope = useSessionScope()
  const [shown, setShown] = useState<number | null>(null)
  const at = shown === null ? undefined : parts[shown]
  const opened = at ? contextOf(at) : null
  return (
    <>
      <div className="lx-user-parts">
        {parts.map((part, index) => {
          const context = contextOf(part)
          // Parts of one sent message never reorder: the position is their identity.
          return context ? (
            <ContextChip
              // oxlint-disable-next-line react/no-array-index-key
              key={index}
              part={context}
              open={shown === index}
              toggle={() => setShown(shown === index ? null : index)}
              post={scope.post}
            />
          ) : (
            // oxlint-disable-next-line react/no-array-index-key
            <PartChip key={index} part={part} cwd={scope.cwd} post={scope.post} />
          )
        })}
      </div>
      <Collapse open={opened !== null}>
        {opened ? <pre className="lx-user-context">{opened.text}</pre> : null}
      </Collapse>
    </>
  )
}

export const UserMessage = memo(function UserMessage({ item }: { readonly item: UserItem }) {
  const text = textOf(item.parts)
  const attached = item.parts.filter((part) => wordsOf(part) === null)
  return (
    <div className="lx-user" data-echo={item.echo} data-vscode-context={messageContext(text)}>
      {text ? <Words text={text} /> : null}
      <Collapse open={attached.length > 0}>
        <Attached parts={attached} />
      </Collapse>
    </div>
  )
})

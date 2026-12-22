/**
 * A command to copy: the command in the code font on the code ground, and a Copy button at its
 * end whose name turns to "Copied" once pressed, for two seconds, said to screen readers by a
 * hidden status. A command is one line, as it is typed (owner, 2026-12-08: never broken over
 * lines): a long one scrolls sideways under the finger, the wheel or the keyboard, and fades at
 * the edge that has more, so its end is never hidden without a sign. Where the person must read
 * the whole line before running it (an install that joins their account, owner 2026-12-13: never
 * cut), `whole` shows it all, wrapped at any character, the Copy button beside it. A `line` is the
 * same without its box: a small line of the text's own font and the copy glyph at its end (a link's
 * address over the ways it opens, owner 2026-12-15: "not as a command, a small line"). Copying goes through
 * `copy` when the host owns the clipboard (a webview posts it to its host), else the browser's.
 */
import { useEffect, useRef, useState } from 'react'

import { feelTouch } from '../lib/feel.ts'
import { useEdges } from '../lib/use-edges.ts'
import { IconButton } from './button.tsx'

/** How long the copied check stays visible before returning to Copy. */
const COPIED_MS = 2000

export interface CopyCommandProps {
  readonly command: string
  /** The Copy button's name when a screen has more than one: "Copy the npm command". */
  readonly label?: string | undefined
  /** How the text reaches the clipboard; the browser's clipboard by default. */
  readonly copy?: ((text: string) => void) | undefined
  readonly className?: string | undefined
  /** Shown whole, wrapped, never scrolled: a line the person reads before running it. */
  readonly whole?: boolean
  /** A command in its box (the default), or a bare line in the text's font. */
  readonly look?: 'box' | 'line'
}

function clipboard(text: string) {
  // A refused write (no focus, no permission) leaves the button as it was: nothing was copied.
  return navigator.clipboard.writeText(text)
}

/** The copy glyph at the line's end: a check once copied (for `COPIED_MS`), said to screen readers
 *  by a hidden status. */
export function CopyButton(props: {
  /** What is copied; as a function, a text long to write out, made only at the press. */
  readonly text: string | (() => string)
  readonly label: string
  readonly small: boolean
  readonly copy: ((text: string) => void) | undefined
}) {
  const [copied, setCopied] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current)
    },
    [],
  )
  const markCopied = () => {
    feelTouch('choice')
    setCopied(true)
    if (timer.current !== null) clearTimeout(timer.current)
    timer.current = setTimeout(() => setCopied(false), COPIED_MS)
  }
  const press = () => {
    const text = typeof props.text === 'string' ? props.text : props.text()
    if (props.copy) {
      props.copy(text)
      markCopied()
      return
    }
    clipboard(text).then(
      () => markCopied(),
      () => setCopied(false),
    )
  }
  return (
    <>
      <IconButton
        size={props.small ? 'sm' : 'md'}
        icon={copied ? 'check' : 'copy'}
        label={copied ? 'Copied' : props.label}
        // The check lands as the line is copied (`lx-pop`), the answer to the press.
        data-done={copied ? '' : undefined}
        onClick={press}
      />
      <span className="lx-sr" role="status">
        {copied ? 'Copied' : ''}
      </span>
    </>
  )
}

export function CopyCommand(props: CopyCommandProps) {
  const { command, className, whole, look = 'box' } = props
  const line = useRef<HTMLDivElement>(null)
  const edges = useEdges(line)
  return (
    <div
      className={className ? `lx-command ${className}` : 'lx-command'}
      data-look={look === 'line' ? 'line' : undefined}
    >
      <div
        ref={line}
        className={whole ? 'lx-command-text' : 'lx-across lx-command-text'}
        data-whole={whole ? '' : undefined}
        data-fade-start={edges.start ? '' : undefined}
        data-fade-end={edges.end ? '' : undefined}
        // A line wider than its box takes the keyboard's arrows: it is focusable when it scrolls.
        tabIndex={edges.start || edges.end ? 0 : undefined}
      >
        <code>{command}</code>
      </div>
      <CopyButton
        text={command}
        label={props.label ?? 'Copy'}
        small={look === 'line'}
        copy={props.copy}
      />
    </div>
  )
}

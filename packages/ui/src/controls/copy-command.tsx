/**
 * A command to copy: the command in the code font on the code ground, and a Copy button at its
 * end whose name turns to "Copied" once pressed (until it loses focus), said to screen readers by
 * a hidden status. A command is one line, as it is typed (owner, 2026-12-08: never broken over
 * lines): a long one scrolls sideways under the finger, the wheel or the keyboard, and fades at
 * the edge that has more, so its end is never hidden without a sign. Where the person must read
 * the whole line before running it (an install that joins their account, owner 2026-12-13: never
 * cut), `whole` shows it all, wrapped at any character, the Copy button beside it. Copying goes through
 * `copy` when the host owns the clipboard (a webview posts it to its host), else the browser's.
 */
import { useRef, useState } from 'react'

import { useEdges } from '../lib/use-edges.ts'
import { IconButton } from './button.tsx'

export interface CopyCommandProps {
  readonly command: string
  /** The Copy button's name when a screen has more than one: "Copy the npm command". */
  readonly label?: string | undefined
  /** How the text reaches the clipboard; the browser's clipboard by default. */
  readonly copy?: ((text: string) => void) | undefined
  readonly className?: string | undefined
  /** Shown whole, wrapped, never scrolled: a line the person reads before running it. */
  readonly whole?: boolean
}

function clipboard(text: string) {
  // A refused write (no focus, no permission) leaves the button as it was: nothing was copied.
  return navigator.clipboard.writeText(text)
}

export function CopyCommand({ command, label, copy, className, whole }: CopyCommandProps) {
  const [copied, setCopied] = useState(false)
  const line = useRef<HTMLDivElement>(null)
  const edges = useEdges(line)
  const press = () => {
    if (copy) {
      copy(command)
      setCopied(true)
      return
    }
    clipboard(command).then(
      () => setCopied(true),
      () => setCopied(false),
    )
  }
  return (
    <div className={className ? `lx-command ${className}` : 'lx-command'}>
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
      <IconButton
        icon={copied ? 'check' : 'copy'}
        label={copied ? 'Copied' : (label ?? 'Copy')}
        // The check lands as the line is copied (`lx-pop`), the answer to the press.
        data-done={copied ? '' : undefined}
        onClick={press}
        onBlur={() => setCopied(false)}
      />
      <span className="lx-sr" role="status">
        {copied ? 'Copied' : ''}
      </span>
    </div>
  )
}

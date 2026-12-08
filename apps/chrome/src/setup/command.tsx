/**
 * A command to run, shown as it is typed, with a Copy button at its end that says Copied once
 * pressed. One line scrolls sideways rather than wrap (a wrapped command reads as two); lines of a
 * file keep their breaks.
 */
import { Icon } from '@localix-code/ui'
import { useState } from 'react'

export interface CommandProps {
  readonly text: string
  /** Read as the command's name by assistive tools: "Copy install command". */
  readonly what: string
}

export function Command({ text, what }: CommandProps) {
  const [copied, setCopied] = useState(false)
  const copy = (): void => {
    navigator.clipboard.writeText(text).then(
      () => setCopied(true),
      () => setCopied(false),
    )
  }
  return (
    <div className="su-command" data-lines={text.includes('\n') ? 'many' : 'one'}>
      <pre className="su-command-text">
        <code>{text}</code>
      </pre>
      <button
        type="button"
        className="su-copy"
        aria-label={copied ? 'Copied' : `Copy ${what}`}
        title={copied ? 'Copied' : 'Copy'}
        onClick={copy}
        onBlur={() => setCopied(false)}
        onMouseLeave={() => setCopied(false)}
      >
        <Icon name={copied ? 'check' : 'copy'} size={14} />
      </button>
    </div>
  )
}

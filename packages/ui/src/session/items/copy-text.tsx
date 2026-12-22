/**
 * Copying from the chat: `useCopied` holds what every copy button here says of itself (Copied,
 * until the pointer or the keys leave it), and `CopyText` is the quiet button in words, under an
 * answer and over a command's output.
 */
import type { Intent } from '@localix-code/contracts'
import { useState } from 'react'

import { Icon } from '../../icons/icon.tsx'
import { cn } from '../../kit/cn.ts'
import { useSessionScope } from '../session-context.tsx'

export function useCopied(post: (intent: Intent) => void) {
  const [copied, setCopied] = useState(false)
  return {
    copied,
    copy: (text: string) => {
      post({ type: 'copy', text })
      setCopied(true)
    },
    rest: () => setCopied(false),
  }
}

export function CopyText(props: {
  readonly label: string
  /** Asked only at the press: a long output is made plain once, when it is copied. */
  readonly text: () => string
  readonly className?: string
}) {
  const { copied, copy, rest } = useCopied(useSessionScope().post)
  return (
    <button
      type="button"
      className={cn('lx-ghost-button', props.className)}
      onClick={() => copy(props.text())}
      onBlur={rest}
      onMouseLeave={rest}
    >
      <Icon name={copied ? 'check' : 'copy'} size={12} />
      {copied ? 'Copied' : props.label}
    </button>
  )
}

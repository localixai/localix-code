/**
 * Copying from the chat: `useCopied` holds what every copy button here says of itself (Copied,
 * until the pointer or the keys leave it), `CopyText` is the quiet button in words, under an
 * answer, and `CopyGlyph` the glyph alone, in the line of an opened call.
 */
import type { Intent } from '@localix-code/contracts'
import { useState } from 'react'

import { IconButton } from '../../controls/button.tsx'
import { Icon } from '../../icons/icon.tsx'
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
}) {
  const { copied, copy, rest } = useCopied(useSessionScope().post)
  return (
    <button
      type="button"
      className="lx-ghost-button"
      onClick={() => copy(props.text())}
      onBlur={rest}
      onMouseLeave={rest}
    >
      <Icon name={copied ? 'check' : 'copy'} size={12} />
      {copied ? 'Copied' : props.label}
    </button>
  )
}

export function CopyGlyph(props: { readonly label: string; readonly text: () => string }) {
  const { copied, copy, rest } = useCopied(useSessionScope().post)
  return (
    <IconButton
      icon={copied ? 'check' : 'copy'}
      label={copied ? 'Copied' : props.label}
      size="sm"
      onClick={() => copy(props.text())}
      onBlur={rest}
      onMouseLeave={rest}
    />
  )
}

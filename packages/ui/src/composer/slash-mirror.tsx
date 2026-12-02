/**
 * What is painted behind the composer's text: a copy of the text laid out with the field's own
 * metrics, in which a leading `/command` the agent offers is drawn on the editor's chat command
 * colours. While there is such a command the field's own glyphs turn transparent (its caret and
 * selection stay), so the copy shows through; otherwise nothing is mounted.
 */
import type { CommandView } from '@localix-code/contracts'
import type { RefObject } from 'react'
import { useEffect, useRef } from 'react'

import { slashToken } from '../lib/composer-text.ts'

export interface SlashMirrorProps {
  readonly text: string
  readonly commands: readonly CommandView[]
  readonly input: RefObject<HTMLTextAreaElement | null>
}

export function SlashMirror({ text, commands, input }: SlashMirrorProps) {
  const mirror = useRef<HTMLDivElement>(null)
  const token = slashToken(text, commands)
  useEffect(() => {
    const field = input.current
    if (!field || !token) return undefined
    const follow = () => {
      if (mirror.current) mirror.current.scrollTop = field.scrollTop
    }
    follow()
    field.addEventListener('scroll', follow, { passive: true })
    return () => field.removeEventListener('scroll', follow)
  }, [input, token, text])
  if (!token) return null
  return (
    <div ref={mirror} className="lx-composer-mirror" aria-hidden="true">
      {text.slice(0, token.start)}
      <span className="lx-slash-token">{text.slice(token.start, token.end)}</span>
      {text.slice(token.end)}
      {/* A trailing line break needs a character after it to take its height. */}
      {text.endsWith('\n') ? ' ' : null}
    </div>
  )
}

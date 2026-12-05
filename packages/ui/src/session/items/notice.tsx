/**
 * A notice the core put in the transcript (the daemon restarted, a prompt could not be sent): one
 * quiet line with a glyph in its level's tone. Errors are announced to screen readers. The chat's
 * live failure is said over the composer instead (`dock/alerts.ts`); this is how it reads as
 * history. An agent that wants a sign-in is no failure: the composer offers it from its state.
 */
import type { NoticeItem, NoticeLevel } from '@localix-code/contracts'
import { memo } from 'react'

import { Icon } from '../../icons/icon.tsx'
import type { IconName } from '../../lib/icon-names.ts'

const LEVELS: {
  readonly [L in NoticeLevel]: { readonly icon: IconName; readonly role: 'note' | 'alert' }
} = {
  info: { icon: 'info', role: 'note' },
  warning: { icon: 'warn', role: 'note' },
  error: { icon: 'warn', role: 'alert' },
}

export const Notice = memo(function Notice({ item }: { readonly item: NoticeItem }) {
  const level = LEVELS[item.level]
  return (
    <div className="lx-notice" data-level={item.level} role={level.role}>
      <Icon name={level.icon} size={12} />
      <span>{item.text}</span>
    </div>
  )
})

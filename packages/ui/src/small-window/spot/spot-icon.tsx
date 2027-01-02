/** A session in the window over other apps: what leads it everywhere, with how it stands in the corner of that: at work, asking, done. */
import type { SessionMarkProps } from '../../controls/session-mark.tsx'
import { SessionMark } from '../../controls/session-mark.tsx'
import { Icon } from '../../icons/icon.tsx'

export type Mark = 'spinner' | 'warn' | 'check'

const SIZE = 16

export const SessionIcon = ({
  mark,
  ...led
}: SessionMarkProps & { readonly mark: Mark | null }) => (
  <span className="lx-spot-icon" aria-hidden="true">
    <SessionMark {...led} size={SIZE} />
    {mark === null ? null : (
      <span className="lx-spot-mark" data-mark={mark}>
        {mark === 'spinner' ? <span className="lx-spinner" /> : <Icon name={mark} size={10} />}
      </span>
    )}
  </span>
)

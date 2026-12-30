/**
 * An app of the person's by its own picture, with how its talk stands in the corner of it: at work,
 * asking, done. The picture is asked of the shell once for each app; until it comes, and for an app
 * that has none, the first letter of its name stands there.
 */
import { useEffect, useState } from 'react'

import type { SessionMarkProps } from '../controls/session-mark.tsx'
import { AppPicture, SessionMark } from '../controls/session-mark.tsx'
import { Icon } from '../icons/icon.tsx'
import type { SpotPort } from './spot-port.ts'
import type { Spot } from './spot.ts'

export type Mark = 'spinner' | 'warn' | 'check'

const known = new Map<string, string>()

/** The picture of the app that stands there now: another may take its place in the same line. */
function usePicture(app: Spot['app'], desk: number | null, port: SpotPort): string | null {
  const [came, setCame] = useState<{ readonly of: string; readonly picture: string } | null>(null)
  const picture = came?.of === app.id ? came.picture : (known.get(app.id) ?? null)
  useEffect(() => {
    if (picture !== null || desk === null) return undefined
    let left = false
    port.icon(desk).then(
      (given) => {
        known.set(app.id, given)
        if (!left) setCame({ of: app.id, picture: given })
      },
      (error: unknown) => port.warn(`the app has no picture: ${String(error)}`),
    )
    return () => {
      left = true
    }
  }, [app.id, desk, port, picture])
  return picture
}

const Marked = ({ mark }: { readonly mark: Mark | null }) =>
  mark === null ? null : (
    <span className="lx-app-mark" data-mark={mark}>
      {mark === 'spinner' ? <span className="lx-spinner" /> : <Icon name={mark} size={10} />}
    </span>
  )

/** The side of a session's mark, with the air an app's picture has of its own. */
const SESSION_SIZE = 16

/** A session that is in no app now, by what leads it everywhere, marked as those that are in one. */
export const SessionIcon = ({
  mark,
  ...led
}: SessionMarkProps & { readonly mark: Mark | null }) => (
  <span className="lx-app-icon" aria-hidden="true">
    <SessionMark {...led} size={SESSION_SIZE} />
    <Marked mark={mark} />
  </span>
)

export function AppIcon(props: {
  readonly app: Spot['app']
  /** The hold on its window; null, there is none now. */
  readonly desk: number | null
  readonly port: SpotPort
  readonly mark?: Mark | null
}) {
  const { app, desk, port, mark = null } = props
  const picture = usePicture(app, desk, port)
  return (
    <span className="lx-app-icon" aria-hidden="true">
      <AppPicture name={app.name} src={picture} />
      <Marked mark={mark} />
    </span>
  )
}

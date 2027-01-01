/**
 * What leads a session wherever one is named, on every device (its row, the crumbs, the palette, a tab,
 * the small window): where it is from, by one order. The app the person asks it from, by the app's own
 * picture; else its agent's mark; before one has it, the neutral glyph of a chat. How it stands
 * (at work, asking, done) is said beside it or in its corner, never in its place. The title is
 * beside it, so only an app, which is written nowhere else, has a name of its own.
 */
import type { AppPictures, HarnessView, SessionRow, ViewState } from '@localix-code/contracts'

import { Icon } from '../icons/icon.tsx'
import { HarnessIcon } from './harness-icon.tsx'

/** What a session's lead is read from: its row, or as much of one as is known. */
export type Led = Partial<Pick<SessionRow, 'harness' | 'app'>>

/** Where the pictures are: the agents' marks and the apps'. */
export interface Marks {
  readonly harnesses: readonly Pick<HarnessView, 'id' | 'icon'>[]
  readonly apps?: AppPictures | undefined
}

export interface SessionMarkProps {
  /** Nothing known of it yet: a chat. */
  readonly of: Led | undefined
  /** Its agent's mark, and its app's picture. */
  readonly svg: string | null
  readonly picture: string | null
  readonly size?: number
}

/** They are, as the page has them. */
export const marksOf = ({ connection, apps }: Pick<ViewState, 'connection' | 'apps'>): Marks => ({
  harnesses: connection.harnesses,
  apps,
})

/** The two pictures of a session, each null where there is none. */
export const picturesOf = (
  of: Led | undefined,
  { harnesses, apps }: Marks,
): Pick<SessionMarkProps, 'svg' | 'picture'> => ({
  svg: harnesses.find(({ id }) => id === of?.harness?.id)?.icon ?? null,
  picture: (of?.app && apps?.[of.app.id]) ?? null,
})

/** An app's picture has air round it, which the marks have not. */
const APP_AIR = 2

/** An app by its picture, an address; without one, by the first letter of its name. */
export const AppPicture = (props: {
  readonly name: string
  readonly src: string | null
  /** Its side in pixels; absent, as large as what it stands in. */
  readonly size?: number
}) => {
  const { name, src, size } = props
  const style = size === undefined ? undefined : { width: size, height: size }
  return src === null ? (
    <span className="lx-app-letter" style={style} role="img" aria-label={name}>
      {name.slice(0, 1)}
    </span>
  ) : (
    <img className="lx-app-picture" src={src} alt={name} style={style} draggable={false} />
  )
}

export function SessionMark({ of, svg, picture, size = 14 }: SessionMarkProps) {
  const { app, harness = null } = of ?? {}
  if (app !== undefined) {
    const src = picture === null ? null : `data:image/png;base64,${picture}`
    return <AppPicture name={app.name} src={src} size={size + APP_AIR} />
  }
  if (harness === null) return <Icon name="chat" size={size} />
  return <HarnessIcon svg={svg} name={harness.name} size={size} />
}

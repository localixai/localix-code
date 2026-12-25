/**
 * A row of a sign-in, the whole of it pressed: a way to sign in, and, once one is under way, what
 * may still be wanted of it. One geometry for all of them: the words on the column's edge, what
 * the press does as a glyph on the other.
 */
import { Icon } from '../icons/icon.tsx'
import type { IconName } from '../lib/icon-names.ts'

export function SignInRow(props: {
  readonly name: string
  readonly about?: string | null
  /** Its name for assistive tools, where the words alone do not say the act. */
  readonly label?: string
  readonly glyph: IconName
  /** The page it opens in the person's browser, instead of an act here. */
  readonly href?: string
  readonly run?: (() => void) | undefined
}) {
  const { name, about, label, glyph, href, run } = props
  const inside = (
    <>
      <span className="lx-signin-way-text">
        <span className="lx-signin-way-name">{name}</span>
        {about ? <span className="lx-signin-way-about">{about}</span> : null}
      </span>
      <Icon name={glyph} />
    </>
  )
  return (
    <li>
      {href === undefined ? (
        <button type="button" className="lx-signin-way" aria-label={label} onClick={run}>
          {inside}
        </button>
      ) : (
        // The person chose the browser by its words: the link asks no more (`page/link-leave.tsx`).
        <a
          className="lx-signin-way"
          href={href}
          target="_blank"
          rel="noreferrer"
          data-lx-asked=""
          onClick={run}
        >
          {inside}
        </a>
      )}
    </li>
  )
}

/**
 * Where the person is, at the top of the phone's drawer: the project as the drawer's title, the
 * computer it is on a soft line under it, and a chevron saying it opens a choice: the whole block
 * is one target that opens the sheet of where the person works (`where-sheet.tsx`; `drawer.css`
 * the look). With no project the computer is the title; with no computer, "Add a computer" is.
 */
import { Icon } from '../icons/icon.tsx'
import { openWhere } from './where.ts'

export function PlaceSwitch(props: {
  readonly label: string
  readonly under?: string | undefined
  readonly title: string | undefined
}) {
  return (
    <button
      type="button"
      title={props.title}
      aria-label={props.under === undefined ? props.label : `${props.label}, ${props.under}`}
      aria-haspopup="dialog"
      aria-description="Projects and computers"
      className="lx-nav-place"
      onClick={openWhere}
    >
      <span className="lx-nav-place-line">
        <span className="lx-nav-place-name">{props.label}</span>
        <Icon name="chevron-down" size={16} className="lx-nav-place-chevron" />
      </span>
      {props.under === undefined ? null : <span className="lx-nav-place-under">{props.under}</span>}
    </button>
  )
}

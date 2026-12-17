/**
 * Where the person is, at the top of the phone's drawer: the project as the drawer's title, the
 * machine it is on a soft line under it, and a chevron saying it leads on: the whole block is one
 * target that opens the drawer's Projects page (`places-page.tsx`; `drawer.css` the look). With
 * no project the machine is the title; with no machine, "Add a machine" is.
 */
import { Icon } from '../icons/icon.tsx'
import { putPlacesOver } from './places-over.ts'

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
      aria-description="Projects and computers"
      className="lx-nav-place"
      onClick={() => putPlacesOver(true)}
    >
      <span className="lx-nav-place-line">
        <span className="lx-nav-place-name">{props.label}</span>
        <Icon name="chevron-right" size={16} className="lx-nav-place-chevron" />
      </span>
      {props.under === undefined ? null : <span className="lx-nav-place-under">{props.under}</span>}
    </button>
  )
}

/**
 * The one switch of the ui: its look alone (a track and a knob), drawn inside whatever carries
 * the role, so a whole row can be the switch (`role="switch"` on the row's button) or a field's
 * own button can. One size and one style for every place, in `controls.css`.
 */

export function SwitchMark({ on }: { readonly on: boolean }) {
  return (
    <span className="lx-switch" data-on={on ? '' : undefined} aria-hidden="true">
      <span className="lx-switch-knob" />
    </span>
  )
}

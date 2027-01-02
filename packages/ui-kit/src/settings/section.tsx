/**
 * A settings section and its rows (PLT-017), as `styles/settings.css` draws them: no card under
 * anything. A section is its title over a hairline, then rows divided by hairlines. A row is a
 * label with its control (`SettingsRow`, the control under the label when the column is narrow,
 * unless it is small enough to stay `inline`; a `wide` one, a set of pictures, then takes the
 * column's whole width and is a row of its own kind)
 * or a thing held (`SettingsItemRow`: its mark, its name and a muted line, its actions on the
 * right at every width); `SettingsNotice` says, as a row, what the section's last change could
 * not do.
 */
import type { ReactNode } from 'react'
import { useId } from 'react'

export function SettingsSection(props: {
  readonly title?: ReactNode
  readonly description?: ReactNode
  readonly actions?: ReactNode
  readonly children: ReactNode
}) {
  const titleId = useId()
  const { title, description, actions } = props
  return (
    <section
      className="lx-settings-section"
      aria-labelledby={title === undefined ? undefined : titleId}
    >
      {title === undefined ? null : (
        <div className="lx-settings-section-head">
          <div>
            <h2 id={titleId} className="lx-settings-section-title">
              {title}
            </h2>
            {description === undefined ? null : (
              <p className="lx-settings-section-line">{description}</p>
            )}
          </div>
          {actions === undefined ? null : <div className="lx-settings-actions">{actions}</div>}
        </div>
      )}
      <div className="lx-settings-rows">{props.children}</div>
    </section>
  )
}

export function SettingsRow(props: {
  readonly label: ReactNode
  /** The control's id, so the label focuses it. */
  readonly labelFor?: string
  readonly hint?: ReactNode
  /** A small control (a picture, a switch) stays on the right at every width, never under. */
  readonly inline?: boolean
  /** A control as wide as it can be (a set of pictures): under its words, the column's width, in a narrow column; `under`, in all but a very wide one. */
  readonly wide?: boolean | 'under'
  readonly children: ReactNode
}) {
  const Label = props.labelFor === undefined ? 'p' : 'label'
  return (
    <div
      className={
        props.wide === undefined || props.wide === false
          ? 'lx-settings-row'
          : 'lx-settings-row lx-settings-row-wide'
      }
      data-under={props.wide === 'under' || undefined}
      data-inline={props.inline === true ? 'true' : undefined}
    >
      <div className="lx-settings-row-text">
        <Label htmlFor={props.labelFor} className="lx-settings-row-label">
          {props.label}
        </Label>
        {props.hint === undefined ? null : <p className="lx-settings-row-hint">{props.hint}</p>}
      </div>
      <div className="lx-settings-row-control">{props.children}</div>
    </div>
  )
}

export function SettingsItemRow(props: {
  /** Its mark in a 40px tile; a list whose rows all look alike goes without. */
  readonly mark?: ReactNode
  readonly title: ReactNode
  readonly detail?: ReactNode
  /** Not in effect (a machine offline, a method not linked): the tile and the name step back. */
  readonly muted?: boolean
  readonly children?: ReactNode
}) {
  return (
    <div className="lx-settings-item-row" data-muted={props.muted === true ? 'true' : undefined}>
      {props.mark === undefined ? null : (
        <span className="lx-settings-mark" aria-hidden="true">
          {props.mark}
        </span>
      )}
      <span className="lx-settings-item-text">
        <span className="lx-settings-item-title">{props.title}</span>
        {props.detail === undefined ? null : (
          <span className="lx-settings-item-detail">{props.detail}</span>
        )}
      </span>
      {props.children === undefined ? null : (
        <span className="lx-settings-actions">{props.children}</span>
      )}
    </div>
  )
}

/** What the last change of a section could not do, in the section, as a row. */
export function SettingsNotice(props: { readonly children: string }) {
  return (
    <p role="alert" className="lx-settings-notice">
      {props.children}
    </p>
  )
}

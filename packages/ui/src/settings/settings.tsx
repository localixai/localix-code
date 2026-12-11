/**
 * Settings as the account cabinet draws them, for every page that holds a list of things or a
 * form: a section card (`SURFACE.card`) with a title, a muted line and its actions on one line,
 * then rows divided by hairlines. A row is a label with its control (`SettingsRow`, the control
 * under the label below 34rem of the card's own width) or a thing held (`SettingsItemRow`: its
 * mark in a 40px tile, its name and a muted line, the actions on the right at every width).
 */
import type { ReactNode } from 'react'
import { useId } from 'react'

import { cn } from '../kit/cn.ts'
import { SURFACE, TYPE } from '../kit/classes.ts'
import { ENTER } from '../kit/motion.ts'

/** A row's height: one line of text and a control, or a name and its muted line. */
export const SETTINGS_ROW = 'min-h-14 py-2'

export function SettingsSection(props: {
  readonly title?: string
  readonly description?: ReactNode
  readonly actions?: ReactNode
  readonly children: ReactNode
}) {
  const titleId = useId()
  const { title, description, actions } = props
  return (
    <section
      aria-labelledby={title === undefined ? undefined : titleId}
      className={cn('flex flex-col', SURFACE.card, ENTER)}
    >
      {title === undefined ? null : (
        <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2 px-4 pt-4 pb-3">
          <div className="flex min-w-0 flex-col gap-0.5">
            <h2 id={titleId} className={cn('m-0 text-[15px] text-foreground', TYPE.title)}>
              {title}
            </h2>
            {description === undefined ? null : (
              <p className="m-0 text-[13px] text-pretty text-muted-foreground">{description}</p>
            )}
          </div>
          {actions === undefined ? null : (
            <div className="flex shrink-0 items-center gap-2">{actions}</div>
          )}
        </div>
      )}
      <div
        className={cn(
          '@container flex flex-col divide-y divide-border px-4',
          title === undefined ? 'py-1' : 'border-t border-border',
        )}
      >
        {props.children}
      </div>
    </section>
  )
}

export function SettingsRow(props: {
  readonly label: ReactNode
  /** The control's id, so the label focuses it. */
  readonly labelFor?: string
  readonly hint?: ReactNode
  readonly children: ReactNode
}) {
  const Label = props.labelFor === undefined ? 'p' : 'label'
  return (
    <div
      className={cn(
        SETTINGS_ROW,
        'flex flex-col justify-center gap-2.5 @[34rem]:flex-row @[34rem]:items-center @[34rem]:justify-between @[34rem]:gap-8',
      )}
    >
      <div className="flex min-w-0 flex-col gap-0.5">
        <Label htmlFor={props.labelFor} className="m-0 text-sm text-foreground">
          {props.label}
        </Label>
        {props.hint === undefined ? null : (
          <p className="m-0 text-xs text-pretty text-muted-foreground">{props.hint}</p>
        )}
      </div>
      <div className="flex min-w-0 flex-col gap-1.5 @[34rem]:max-w-[min(26rem,60%)] @[34rem]:min-w-72 @[34rem]:shrink-0 @[34rem]:items-end">
        {props.children}
      </div>
    </div>
  )
}

export function SettingsItemRow(props: {
  /** Its mark in a 40px tile; a list whose rows all look alike goes without. */
  readonly mark?: ReactNode
  readonly title: ReactNode
  readonly detail?: ReactNode
  /** Not in effect (a daemon not in use, a machine offline): the tile and the name step back. */
  readonly muted?: boolean
  readonly children?: ReactNode
}) {
  const { muted = false } = props
  return (
    <div className={cn(SETTINGS_ROW, 'flex items-center gap-3')}>
      {props.mark === undefined ? null : (
        <span
          aria-hidden="true"
          className={cn(
            'grid size-10 shrink-0 place-items-center rounded-xl bg-foreground/[0.06] text-foreground [&_svg]:size-5',
            muted && 'text-muted-foreground',
          )}
        >
          {props.mark}
        </span>
      )}
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span
          className={cn('truncate text-sm', muted ? 'text-muted-foreground' : 'text-foreground')}
        >
          {props.title}
        </span>
        {props.detail === undefined ? null : (
          <span className="truncate text-xs text-muted-foreground">{props.detail}</span>
        )}
      </span>
      {props.children === undefined ? null : (
        <span className="flex shrink-0 items-center gap-2">{props.children}</span>
      )}
    </div>
  )
}

/** What the last change of a section could not do, in the section, as a row. */
export function SettingsNotice(props: { readonly children: string }) {
  return (
    <p
      role="alert"
      className={cn(SETTINGS_ROW, 'm-0 flex items-center text-[13px] leading-5 text-destructive')}
    >
      {props.children}
    </p>
  )
}

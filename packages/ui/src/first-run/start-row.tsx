/**
 * A row of a start's screen (`start-screen.tsx`): its mark, its name and one quiet line under it. An
 * agent is one of a set, chosen and then gone on with (`agent-choice.tsx`); a device is opened by
 * the press (`device/device-choice.tsx`).
 */
import type { ComponentProps, ReactNode } from 'react'

export function StartRow(
  props: {
    readonly mark: ReactNode
    readonly name: string
    readonly about: string | null
  } & Omit<ComponentProps<'button'>, 'name' | 'about' | 'type' | 'className' | 'children'>,
) {
  const { mark, name, about, ...button } = props
  return (
    <button {...button} type="button" className="lx-begin-agent">
      {mark}
      <span className="lx-begin-agent-text">
        <span className="lx-begin-agent-name">{name}</span>
        {about === null ? null : <span className="lx-begin-agent-about">{about}</span>}
      </span>
    </button>
  )
}

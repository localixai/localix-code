/**
 * A rail's button, as the account cabinet's: a glyph in a rounded square, 44px where a finger
 * presses it and 40 with a pointer, lit when it is where the person is (`aria-current`) or what
 * is open (`aria-expanded`). The web's sections and the workspace's shut side are its rails.
 */
import { Icon } from '../icons/icon.tsx'
import { FOCUS, PRESS, ROW } from '../kit/classes.ts'
import { cn } from '../kit/cn.ts'
import type { IconName } from '../lib/icon-names.ts'

export function RailButton(props: {
  readonly icon: IconName
  readonly label: string
  readonly active: boolean
  readonly onSelect: () => void
  /** A section the rail goes to (`page`), or a panel it opens (`panel`). */
  readonly role?: 'page' | 'panel'
}) {
  const { icon, label, active, onSelect } = props
  const panel = props.role === 'panel'
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-current={!panel && active ? 'page' : undefined}
      aria-expanded={panel ? active : undefined}
      onClick={onSelect}
      className={cn(
        'relative flex size-10 shrink-0 items-center justify-center rounded-lg text-muted-foreground pointer-coarse:size-11 pointer-fine:hover:text-foreground',
        ROW.hover,
        PRESS.icon,
        FOCUS,
        active && cn(ROW.chosen, 'text-foreground'),
      )}
    >
      <Icon name={icon} size={20} />
    </button>
  )
}

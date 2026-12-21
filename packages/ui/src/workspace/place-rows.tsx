/**
 * The crumbs at the phone drawer's top: one switch (`place-switch.tsx`), the project over the
 * computer it is on, which opens the sheet of where the person works (`where-sheet.tsx`). The
 * chat is the screen itself, so it has no row here.
 */
import type { CrumbsProps } from './crumbs-props.ts'
import { baseName } from './place-entries.tsx'
import { PlaceSwitch } from './place-switch.tsx'

function Switch(props: CrumbsProps) {
  const current = props.servers.find((each) => each.id === props.server)
  const folder = props.work?.folder ?? ''
  if (props.work === null || current === undefined)
    return (
      <PlaceSwitch
        label={current?.name ?? 'Add a computer'}
        title={current === undefined ? undefined : `${current.name} on ${current.detail}`}
      />
    )
  return (
    <PlaceSwitch
      label={folder === '' ? 'Open a project' : baseName(folder)}
      under={current.name}
      title={folder === '' ? undefined : folder}
    />
  )
}

export function PlaceRows(props: CrumbsProps) {
  return (
    <nav aria-label="Where you are" className="lx-nav-rows">
      <Switch {...props} />
    </nav>
  )
}

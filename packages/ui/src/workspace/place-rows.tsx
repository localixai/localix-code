/**
 * The crumbs at the phone drawer's top: one switch (`place-switch.tsx`), the project over the
 * machine it is on, leading to the drawer's Projects page (`places-page.tsx`), which stands in
 * the switch's place while it is open. The chat is the screen itself, so it has no row here.
 */
import type { CrumbsProps } from './crumbs-props.ts'
import { baseName } from './place-entries.tsx'
import { PlaceSwitch } from './place-switch.tsx'
import { PlacesPage } from './places-page.tsx'
import { usePlacesOver } from './places-over.ts'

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
  const over = usePlacesOver()
  return over ? (
    <PlacesPage {...props} />
  ) : (
    <nav aria-label="Where you are" className="lx-nav-rows">
      <Switch {...props} />
    </nav>
  )
}

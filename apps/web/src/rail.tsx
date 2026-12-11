/**
 * The rail, as the cabinet's: the workspace's one section at its top (pressed again where the
 * workspace's side does not fit beside its panes, it opens the side over them) and, at its foot, the
 * connections (their page, to switch, add or forget one), named by the daemon in use.
 */
import { RailButton } from '@localix-code/ui'

export type Section = 'workspace' | 'connections'

export function Rail(props: {
  readonly section: Section
  readonly go: (section: Section) => void
  /** What the connections button is named by: the daemon in use. */
  readonly connected: string
  /** No workspace without a daemon to open it on. */
  readonly canWork: boolean
  /** The workspace's side is open over its panes: its button, pressed again, shuts it. */
  readonly sideOpen: boolean
}) {
  const { section, go } = props
  return (
    <nav aria-label="Sections" className="flex h-full w-11 flex-col items-center gap-1 pt-3 pb-2">
      {props.canWork ? (
        <RailButton
          icon="terminal"
          label={props.sideOpen ? 'Workspace: close the sidebar' : 'Workspace'}
          active={section === 'workspace'}
          onSelect={() => go('workspace')}
        />
      ) : null}
      <RailButton
        icon="server"
        label={props.connected}
        active={section === 'connections'}
        onSelect={() => go('connections')}
      />
    </nav>
  )
}

/**
 * The bar under a web page on a phone, where the thumb is: Back, Forward, Reload (Stop while it
 * loads), a comment for the agent, and the rest in a menu, the ui's bottom sheet: Find, Copy Link,
 * Open in Browser, and Desktop Size, a page laid out as a laptop has it and drawn to the phone's
 * width. While an agent works in the page Stop the Agent stands in the middle of the bar.
 */
import { IconButton } from '../controls/button.tsx'
import { Menu } from '../controls/menu.tsx'
import { useHost } from '../host.tsx'
import { openPage } from '../lib/open-page.ts'
import type { NamedSize } from './page-address.ts'
import { DESKTOP_SIZE } from './page-address.ts'
import type { WebBarProps } from './web-bar.tsx'
import { ReloadStop, StopAgent } from './web-bar.tsx'

const ROWS = ['find', 'copy', 'outside', 'desktop'] as const
type Row = (typeof ROWS)[number]

const LABELS: { readonly [R in Row]: string } = {
  find: 'Find in Page',
  copy: 'Copy Link',
  outside: 'Open in Browser',
  desktop: 'Desktop Size',
}

function MoreMenu(props: Pick<WebBarProps, 'state' | 'size' | 'sized' | 'find'>) {
  const host = useHost()
  const desktop: NamedSize | null = props.size
  const run: { readonly [R in Row]: () => void } = {
    find: props.find,
    copy: () => host.post({ type: 'copy', text: props.state.url }),
    outside: () => openPage(props.state.url),
    desktop: () => props.sized(desktop === null ? DESKTOP_SIZE : null),
  }
  return (
    <Menu
      label="Page"
      entries={ROWS.map((id) => ({
        id,
        label: LABELS[id],
        ...(id === 'desktop' ? { checked: desktop !== null, divided: true } : {}),
      }))}
      pick={(entry) => run[entry.id as Row]()}
      side="top"
      align="end"
      trigger={(trigger) => <IconButton icon="dots" label="More" {...trigger} />}
    />
  )
}

export function WebFoot(props: WebBarProps) {
  const { state, go } = props
  return (
    <div className="lx-web-foot" role="toolbar" aria-label="Page">
      <IconButton
        icon="arrow-left"
        label="Back"
        disabled={!state.back}
        onClick={() => go('back')}
      />
      <IconButton
        icon="arrow-right"
        label="Forward"
        disabled={!state.forward}
        onClick={() => go('forward')}
      />
      <ReloadStop loading={state.loading} go={go} />
      <StopAgent page={props.page} />
      <IconButton
        icon="chat"
        label="Comment on an Element"
        aria-pressed={props.commenting}
        disabled={state.failed !== null}
        onClick={props.comment}
      />
      <MoreMenu {...props} />
    </div>
  )
}

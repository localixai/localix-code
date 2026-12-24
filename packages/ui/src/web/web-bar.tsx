/**
 * The bar over a web page (TERM-136): Back, Forward, Reload (Stop while it loads), the address,
 * then the page's tools: its size, find, a comment for the agent, and Open in Browser. The tools
 * are icons alone, their words in their tooltips; the address is the one field
 * (`address-field.tsx`). A phone's sheet has its own (`page-head.tsx`, `web-foot.tsx`).
 */
import { IconButton } from '../controls/button.tsx'
import { Menu } from '../controls/menu.tsx'
import type { ListEntry } from '../controls/option-list.tsx'
import { Icon } from '../icons/icon.tsx'
import { commentsWords } from './comments-words.ts'
import { AddressField } from './address-field.tsx'
import type { NamedSize } from './page-address.ts'
import { PAGE_SIZES } from './page-address.ts'
import type { Going } from './web-pages.ts'
import { stopPageWork, usePageWorking } from './page-work.ts'
import type { PageState } from './web-pages.ts'

const FIT = 'fit'

/** The Size menu's rows: the pane's own size first, then each device's, the chosen one checked. */
const sizeEntries = (size: NamedSize | null): readonly ListEntry[] => [
  { id: FIT, label: 'Fit to Pane', checked: size === null },
  ...PAGE_SIZES.map((each, at) => ({
    id: String(at),
    label: each.name,
    detail: `${each.width} × ${each.height}`,
    checked: size?.name === each.name,
    divided: at === 0,
  })),
]

function SizeMenu(props: {
  readonly size: NamedSize | null
  readonly sized: (size: NamedSize | null) => void
}) {
  return (
    <Menu
      label="Page Size"
      entries={sizeEntries(props.size)}
      pick={(entry) =>
        props.sized(entry.id === FIT ? null : (PAGE_SIZES[Number(entry.id)] ?? null))
      }
      align="end"
      trigger={(trigger) => (
        <IconButton
          icon="phone"
          label="Page Size"
          aria-pressed={props.size !== null}
          {...trigger}
        />
      )}
    />
  )
}

export interface WebBarProps {
  readonly state: PageState
  readonly go: (where: Going) => void
  readonly size: NamedSize | null
  readonly sized: (size: NamedSize | null) => void
  readonly finding: boolean
  readonly find: () => void
  readonly commenting: boolean
  readonly comment: () => void
  /** How many comments the page has in the message being written. */
  readonly comments: number
  /**
   * The page's id: while an agent works in it, a control after the address stops the agent. It
   * comes in ahead of the others, so none of them moves under the pointer as it comes and goes.
   */
  readonly page: string
}

/** How many comments wait in the message, on the corner of the control before it. */
export const CommentCount = ({ count }: { readonly count: number }) =>
  count === 0 ? null : (
    <span className="lx-web-count" role="status" aria-label={commentsWords(count)}>
      {count}
    </span>
  )

/** Stop the Agent, while an agent acts in page `page`; nothing otherwise. */
export function StopAgent({ page }: { readonly page: string }) {
  if (!usePageWorking(page)) return null
  return <IconButton icon="stop" label="Stop the Agent" onClick={() => stopPageWork(page)} />
}

/** Back, Forward, and Reload, or Stop while the page loads. */
export function PageSteps({ state, go }: Pick<WebBarProps, 'state' | 'go'>) {
  return (
    <>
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
      {state.loading ? (
        <IconButton icon="stop" label="Stop" onClick={() => go('stop')} />
      ) : (
        <IconButton icon="retry" label="Reload" onClick={() => go('reload')} />
      )}
    </>
  )
}

export function WebBar(props: WebBarProps) {
  const { state, go } = props
  return (
    <div className="lx-web-bar" role="toolbar" aria-label="Page">
      <PageSteps state={state} go={go} />
      <AddressField url={state.url} go={go} />
      <StopAgent page={props.page} />
      <SizeMenu size={props.size} sized={props.sized} />
      <IconButton icon="search" label="Find" aria-pressed={props.finding} onClick={props.find} />
      <span className="lx-web-commenting">
        <IconButton
          icon="chat"
          label="Comment on an Element"
          aria-pressed={props.commenting}
          onClick={props.comment}
        />
        <CommentCount count={props.comments} />
      </span>
      <a
        className="lx-icon-button lx-icon-button-md"
        href={state.url}
        target="_blank"
        rel="noreferrer"
        data-lx-asked
        aria-label="Open in Browser"
        title="Open in Browser"
      >
        <Icon name="open" />
      </a>
    </div>
  )
}

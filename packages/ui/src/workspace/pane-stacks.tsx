/** Chat and document stacks keep their contents mounted when the pane divider moves. */
import type { ReactNode } from 'react'
import { useTakenAway } from './tear-way.ts'
import type { EmptyActs } from './empty-window.tsx'
import { EmptyWindow } from './empty-window.tsx'
import { useMemo, useRef, useState } from 'react'
import { ChatFindRow } from '../session/chat-find-row.tsx'
import { RowsSearched } from '../session/row-window.ts'
import { cn } from '../kit/cn.ts'
import { usePhone } from '../lib/screen.ts'
import { Page, placeOf } from '../page/page.tsx'
import type { PageStore } from '../page/store.ts'
import type { HostPlaces } from '../slots.tsx'
import { useSlots } from '../slots.tsx'
import type { Front, Work } from './front.ts'
import type { ChatPane } from './layout-store.ts'
import type { WorkspaceReaders } from './readers.ts'
import { chatOf } from './route.ts'
import { Center } from './center.tsx'
import type { TabWays } from './tab-menu.tsx'
import { ChatMark, ChatTabButton } from './chat-tab.tsx'
import { CHAT, CHAT_LEAST } from './panes.ts'
import { Splitter } from '../controls/splitter.tsx'
import { ProjectChoice } from './project-choice.tsx'
/** The chat's slots in the workspace: its places, the host's offer of agents and what a new chat
 *  shows with no machine. No corner: the window's bar already starts a work session, the side lists
 *  the sessions and the foot opens Settings, so the chat repeats none of them. */
function useChatSlots(places: HostPlaces) {
  // The host's own, given to the workspace's scope, reach the chat's too.
  const { noDaemon, openProject, app } = useSlots()
  return useMemo(
    () => ({
      places,
      ownAccount: true,
      pickerOverComposer: true,
      ...(noDaemon ? { noDaemon } : {}),
      ...(openProject ? { openProject } : {}),
      // An update of the app's is said over the field.
      ...(app ? { app } : {}),
    }),
    [places, noDaemon, openProject, app],
  )
}

/**
 * What a press or the keys put in use, beside each other: the documents, or the chat beside them
 * (⌘W then closes it, ⌘D splits beside a document).
 */
const usesOf = (front: Front, beside: boolean) => ({
  inDocs: front.chatFront ? front.toDoc : undefined,
  inChat: beside && !front.chatFront ? front.showChat : undefined,
})

/**
 * The panes' row: hidden, all of it kept, while a layer of the side stands in its place. On a
 * phone the layer is a page laid over the chat instead (`phone.css`), so the chat stays drawn
 * under it, out of reach, and shows the moment the page slides off: never a blank screen that
 * fades in.
 */
const rowOf = (away: boolean | undefined, been: boolean, phone: boolean) => ({
  className: cn(
    'relative min-h-0 min-w-0 flex-1',
    away === true && !phone ? 'hidden' : 'flex',
    been && away !== true && !phone && 'lx-panes-back',
  ),
  inert: away === true && phone,
})

/** Whether the documents have the middle, or share it with the chat. On a phone they rise over it in
 *  a sheet instead: with no project, where no chat is, the choice of one stays behind them. */
export const takesMiddle = (work: Pick<Work, 'docs'>, project: boolean, phone: boolean): boolean =>
  work.docs.docs.length > 0 && (project || !phone)

/** Whether the panes have been away under a layer: back from it, they fade in where they stood. */
function useBeenAway(away: boolean | undefined): boolean {
  const [been, setBeen] = useState(false)
  if (away === true && !been) setBeen(true)
  return been
}

/**
 * The documents and the chat: side by side, the chat alone without documents, or one pane whose
 * row of tabs ends with the chat. The chat is drawn in one place for all three, so it never loses
 * what it holds as the width changes. Both columns glide as a layout moves them (`data-glide`; the documents cut
 * at their column's edge),
 * but the chat laid over the documents as one of their tabs is shown and hidden, never moved.
 */
export function Panes(props: {
  readonly store: PageStore
  readonly readers: WorkspaceReaders
  readonly work: Work
  readonly front: Front
  readonly merged: boolean
  readonly chat: ChatPane
  readonly changed: unknown
  readonly adding: boolean
  readonly title: string
  readonly places: HostPlaces
  /** What a tab's menu does beyond closing. */
  readonly tabWays?: TabWays
  /** What the empty pane offers to start. */
  readonly starts: EmptyActs
  /** A project is open. With none there is no chat: the pages it opens stand full width, and
   *  with none open the middle is the choice of a project (`project-choice.tsx`). */
  readonly project: boolean
  /** A layer of the side stands in the main place (`side-stack.tsx`): the panes stay, hidden. */
  readonly away?: boolean
}) {
  const been = useBeenAway(props.away)
  const phone = usePhone()
  const { store, work, front, merged } = props
  // A tab another window took is closed here on its word, where the page has other windows.
  useTakenAway(work, props.tabWays?.session !== undefined)
  const slots = useChatSlots(props.places)
  const hasDocs = takesMiddle(work, props.project, phone)
  const chatTab = chatTabOf(<ChatMark store={store} />, props.title, merged, front)
  const chatOpen = props.project && front.chatOpen
  const beside = hasDocs && !merged && chatOpen
  const { inDocs, inChat } = usesOf(front, beside)
  return (
    <div {...rowOf(props.away, been, phone)}>
      {!props.project && !hasDocs ? <ProjectChoice store={store} /> : null}
      {props.project && !hasDocs && !chatOpen && <EmptyWindow acts={props.starts} />}
      <div
        className={cn('min-h-0 min-w-0 flex-1 flex-col overflow-clip', hasDocs ? 'flex' : 'hidden')}
        data-glide="inner"
      >
        <Center
          use={inDocs}
          adding={props.adding}
          store={store}
          readers={props.readers}
          docs={work.docs}
          show={front.show}
          close={work.close}
          change={work.change}
          drag={dragOf(work, props.tabWays)}
          changed={props.changed}
          {...(props.tabWays ? { tabWays: props.tabWays } : {})}
          {...(merged && chatOpen ? { chat: chatTab } : {})}
        />
      </div>
      {props.project ? (
        <ChatStack
          store={store}
          slots={slots}
          stack={{ front, merged, hasDocs, beside }}
          tab={chatTab}
          chat={props.chat}
          inChat={inChat}
        />
      ) : null}
    </div>
  )
}

/** The chat's column: its tab (when beside the documents), its find row and its page, and the
 *  splitter that sets its width while it stands beside them. */
function ChatStack(props: {
  readonly store: PageStore
  readonly slots: ReturnType<typeof useChatSlots>
  readonly stack: Parameters<typeof stackClass>[0]
  readonly tab: ReturnType<typeof chatTabOf>
  readonly chat: ChatPane
  readonly inChat: (() => void) | undefined
}) {
  const chatStack = useRef<HTMLDivElement>(null)
  const [searched, search] = useState(false)
  const { merged, beside } = props.stack
  return (
    <div
      style={beside ? { width: props.chat.width } : undefined}
      className={stackClass(props.stack)}
      data-glide={merged ? undefined : ''}
    >
      <div
        ref={chatStack}
        className="lx-chat-stack"
        onPointerDownCapture={props.inChat}
        onFocusCapture={props.inChat}
      >
        {!merged && (
          <div className="lx-work-tabs" role="tablist" aria-label="Chat">
            <ChatTabButton tab={props.tab} />
          </div>
        )}
        <ChatFindRow
          chat={chatStack}
          session={chatOf(props.store.snapshot().route) ?? undefined}
          search={search}
          store={props.store}
        />
        <RowsSearched value={searched}>
          <Page store={props.store} place={placeOf(document.documentElement)} slots={props.slots} />
        </RowsSearched>
      </div>
      {beside ? (
        <Splitter
          label="Chat width"
          value={props.chat.width}
          min={CHAT_LEAST}
          max={props.chat.most}
          reset={CHAT}
          grows="left"
          set={props.chat.set}
          className="left-0"
        />
      ) : null}
    </div>
  )
}

/** The chat's tab: in front beside the documents, or as one of their tabs while it is. */
const chatTabOf = (lead: ReactNode, label: string, merged: boolean, front: Front) => ({
  lead,
  label,
  front: !merged || front.chatFront,
  show: front.showChat,
  close: front.closeChat,
})

/** What the tab row's drags do: open a file, move a tab, and tear one out where the host can. */
const dragOf = (work: Work, ways: TabWays | undefined) => ({
  open: work.open,
  move: work.move,
  ...(ways?.tearOut ? { tearOut: ways.tearOut } : {}),
  ...(ways?.session === undefined ? {} : { session: ways.session }),
})

function stackClass({
  front,
  merged,
  hasDocs,
  beside,
}: {
  front: Front
  merged: boolean
  hasDocs: boolean
  beside: boolean
}) {
  return cn(
    'min-w-0',
    !front.chatOpen && 'hidden',
    !hasDocs && 'relative flex-1',
    beside && 'relative shrink-0 lx-split-chat',
    merged && cn('absolute inset-x-0 lx-merged-chat bottom-0', !front.chatFront && 'hidden'),
  )
}

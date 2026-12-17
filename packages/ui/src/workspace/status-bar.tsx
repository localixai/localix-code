/**
 * One status line spans the whole window, including the project sidebar. On its left, the cup (Buy
 * Us a Coffee: the lab's tip page, the one place in the window that asks for support) and
 * Settings, as docs/ui.md "The frame" has them; then the project's branch and its changes. On its
 * right, the computer the window is on: where the host's app keeps its engine (`Slots.keeper`),
 * the item docs/ui.md "The frame" draws ("Updating…" with the working ring while an update runs,
 * "Update Failed" with its dot orange, nothing at rest, each opening Settings); elsewhere the
 * computer's name, opening its page. No engine's name or version (TERM-150). Then the project's sessions at work ("2 working") or
 * waiting on the person ("1 waiting", its dot orange; these first), a press showing the first of
 * them, and Terminal.
 */
import { keeperItem } from '../home/keeper.ts'
import { useKeeper } from '../home/use-keeper.ts'
import { Icon } from '../icons/icon.tsx'
import { StatusGroups } from './window.tsx'
import type { GitStatusView } from './readers.ts'
import type { EventLead, WorkItem } from './events.ts'
import { workWords } from './events.ts'

export function StatusBar(props: {
  readonly git: GitStatusView
  readonly showGit: () => void
  /** Shows the terminal; none with no project open (a terminal runs in the project's folder). */
  readonly terminal: (() => void) | null
  /** The computer the window is on, by its name, opening its page (This Computer's where the host
   *  runs it); its engine's version is under that page's Advanced alone (TERM-150). */
  readonly daemon: { readonly name: string; readonly open: () => void }
  readonly settings: () => void
  /** Opens the lab's tip page outside the app. */
  readonly support: () => void
  /** The project's chats and terminals at work or waiting, and what brings the first in front. */
  readonly work: { readonly item: WorkItem | null; readonly show: (lead: EventLead) => void } | null
}) {
  const { git, showGit, daemon } = props
  const count = new Set(git.files.map((file) => file.path)).size
  return (
    <footer className="lx-work-foot" aria-label="Status">
      <StatusGroups
        start={
          <>
            <button
              type="button"
              aria-label="Buy Us a Coffee"
              title="Buy Us a Coffee"
              onClick={props.support}
            >
              <Icon name="coffee" />
            </button>
            <button type="button" aria-label="Settings" title="Settings" onClick={props.settings}>
              <Icon name="gear" />
            </button>
            {git.repository && (
              <>
                <button type="button" className="lx-work-branch" onClick={showGit}>
                  <Icon name="branch" />
                  <span>{git.branch ?? 'detached'}</span>
                </button>
                {count > 0 && (
                  <button type="button" className="lx-work-count" onClick={showGit}>
                    <Icon name="diff" />
                    {count === 1 ? '1 change' : `${count} changes`}
                  </button>
                )}
              </>
            )}
          </>
        }
        end={
          <>
            <DaemonItem name={daemon.name} open={daemon.open} settings={props.settings} />
            {props.work ? <WorkButton {...props.work} /> : null}
            {props.terminal ? (
              <button
                type="button"
                title="Show Terminal"
                aria-label="Terminal"
                onClick={props.terminal}
              >
                <Icon name="terminal" />
                Terminal
              </button>
            ) : null}
          </>
        }
      />
    </footer>
  )
}

/** The computer's item: the keeper's where the host keeps its engine (an update at work or
 *  failed, else nothing), else the computer's name. */
function DaemonItem(props: {
  readonly name: string
  readonly open: () => void
  readonly settings: () => void
}) {
  const kept = useKeeper()
  if (kept === null)
    return (
      <button type="button" title={props.name} aria-label={props.name} onClick={props.open}>
        <Icon name="server" />
        <span>{props.name}</span>
      </button>
    )
  const item = keeperItem(kept.told)
  if (item === null) return null
  return (
    <button
      type="button"
      className="lx-keeper-item"
      title={item.said}
      aria-label={item.said}
      data-tone={item.tone}
      onClick={props.settings}
    >
      {item.tone === 'busy' ? (
        <span className="lx-spinner" aria-hidden="true" />
      ) : (
        <Icon name="server" />
      )}
      <span>{item.words}</span>
    </button>
  )
}

/** The project's work: "1 waiting" before "2 working", the first of them a press away. */
function WorkButton(props: {
  readonly item: WorkItem | null
  readonly show: (lead: EventLead) => void
}) {
  const { item } = props
  if (item === null) return null
  const { words, said } = workWords(item)
  return (
    <button
      type="button"
      className="lx-work-item"
      data-waits={item.waiting > 0 || undefined}
      title={said}
      aria-label={said}
      onClick={() => props.show(item.first)}
    >
      <span className="lx-work-dot" aria-hidden="true" />
      <span>{words}</span>
    </button>
  )
}

/**
 * The new session (not started with an agent yet) at the head of a project's list: its name as
 * its tab and the crumbs say it ("New Session", `chatName`), a neutral icon and concise detail
 * line for any open terminals, pages or tabs, and "New" where a session's time stands. Marked as
 * the one shown while it is; listed too while another session is shown and it holds words or
 * documents (`workspace/draft-chat.ts`), so a press goes back to them.
 */
import { Icon } from '../icons/icon.tsx'

/** Non-agent leading glyph for an unstarted session. */
export type DraftIcon = 'chat' | 'terminal' | 'globe'

/** The new session a project's list shows first: its name, icon, optional detail, shown state. */
export interface DraftChat {
  readonly name: string
  readonly shown: boolean
  readonly open: () => void
  readonly icon?: DraftIcon | undefined
  readonly detail?: string | undefined
}

export function DraftRow({ draft }: { readonly draft: DraftChat }) {
  return (
    <ul className="lx-session-rows lx-draft-rows" aria-label="New session">
      <li className="lx-session-row" data-on={draft.shown ? '' : undefined}>
        <button
          type="button"
          className="lx-session-button"
          aria-current={draft.shown ? 'page' : undefined}
          onClick={draft.open}
        >
          <span className="lx-row-lead">
            <Icon name={draft.icon ?? 'chat'} size={14} />
          </span>
          <span className="lx-row-body">
            <span className="lx-row-main">
              <span className="lx-row-title">{draft.name}</span>
              <span className="lx-row-time">New</span>
            </span>
            {draft.detail ? (
              <span className="lx-row-meta">
                <span className="lx-row-folder">{draft.detail}</span>
              </span>
            ) : null}
          </span>
        </button>
      </li>
    </ul>
  )
}

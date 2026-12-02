//! The chat coordinates its React surfaces without giving them access to the host protocol.
//! It reads the whole state once per frame; each surface is given only its own slices, and those
//! that did not change are not drawn again (a streamed reply redraws the conversation alone).
//! Nothing sits under the composer: model, reasoning and usage are in its foot row; the model's
//! choices and the chats are the window's own menus (`model-menu.ts`, `history.tsx`). What the
//! draft holds besides words (files, and the sources the host tells of), the start page's rows and
//! the paths that open are read here too.
import React, { useCallback, useLayoutEffect, useMemo, useRef, useSyncExternalStore } from 'react'
import { ChatActions, historyMenu } from './history'
import { Conversation } from './conversation'
import { Composer } from './composer'
import { Subagents, SubagentTrail, useLaunches } from './subagent-view'
import { BackgroundStrip } from './background-strip'
import { workOf } from './background'
import { ActivitySteps, ActivityTrail, chainOf } from './activity-view'
import { PanelHost } from './panel'
import { activeAgent, placeOptions } from './settings'
import { footFace } from './model-face'
import { modelMenu } from './model-menu'
import { UsageCard } from './usage'
import { ChatStyle } from './style'
import { DropLine, useDrop } from './drop'
import { editorRef, refFace } from './prompt-blocks'
import { reviewRequest, startItems } from './start-items'
import { sourceRef } from './sources'
import { Terminals } from './tool-content'
import type { Chat as ChatModel } from './session'
import type { StartProps } from './start'
import type { Ref } from './prompt-blocks'

/** What the chat asks of the window: its menus, over a button low in the page or under one, and
 *  a web address opened in the browser. */
export interface Bridge {
  readonly menu: (anchor: Element, entries: readonly KitEntry[]) => void
  readonly menuUnder: (anchor: Element, entries: readonly KitEntry[]) => void
  readonly openLink: (url: string) => void
}

/** A list of refs with the ones that are none left out. */
const present = (refs: readonly (Ref | null)[]): Ref[] => refs.filter((ref): ref is Ref => ref !== null)

export function Chat({ chat, bridge }: { chat: ChatModel; bridge: Bridge }) {
  const state = useSyncExternalStore(chat.subscribe, chat.snapshot)
  const options = useMemo(() => placeOptions(state.options), [state.options])
  const harness = state.harnesses.find((h) => h.id === activeAgent(options.model)) ??
    (state.harnesses.length === 1 ? state.harnesses[0] : undefined)
  const face = useMemo(() => footFace(options, { icons: state.icons, harness }), [options, state.icons, harness])
  const plan = harness ? state.usage[harness.id] : undefined
  const usage = useMemo(() => ({ context: state.context, totals: state.totals, usage: plan }),
    [state.context, state.totals, plan])
  const canSwitch = state.unsent && !state.busy
  const compact = state.commands.some((command) => command.name === 'compact')
  useLayoutEffect(() => { document.title = state.title }, [state.title])
  // The menus are built as they open, from the state of that moment.
  const models = useCallback(() => modelMenu({
    model: options.model, settings: face.settings, effort: face.effort, harnesses: state.harnesses,
    canSwitch, configuring: state.configuring, choose: chat.choose, pending: state.pending,
  }), [options.model, face, state.harnesses, canSwitch, state.configuring, state.pending, chat])
  // The chats are read as the menu opens, so the corner is not drawn again for each streamed word.
  const latest = useRef(state)
  latest.current = state
  const history = useCallback((anchor: Element) => bridge.menuUnder(anchor, historyMenu(latest.current, chat.open)),
    [bridge, chat])
  const over = useDrop(chat, state.linked)
  const implicit = useMemo(() => chat.implicit(), [chat, state.editor, state.skip])
  const context = useMemo(() => ({ refs: state.refs, implicit, glyphs: state.glyphs, folder: state.folder,
    fill: state.fill, sources: state.sources }), [state.refs, implicit, state.glyphs, state.folder, state.fill, state.sources])
  const paths = useMemo(() => ({ exists: chat.exists, reveal: chat.reveal, show: chat.show, glyphs: state.glyphs,
    folder: state.folder }), [chat, state.glyphs, state.folder])
  const editorFile = editorRef(state.editor)
  const editorName = state.editor ? state.editor.name || (editorFile ? refFace(editorFile).name : '') : null
  const changes = state.sources.changes.count
  const items = useMemo(() => startItems({ editor: editorName ? { name: editorName } : null, changes }),
    [editorName, changes])
  const run = useCallback<StartProps['run']>((id, anchor) => {
    if (id === 'ask') { chat.attach(present([editorRef(latest.current.editor)])); chat.fill({}) }
    // The changes go as their chip, with words that ask for the review; nothing is sent yet.
    if (id === 'review') {
      chat.attach(present([sourceRef('changes', latest.current.sources)]))
      chat.fill({ text: reviewRequest })
    }
    if (id === 'context') chat.fill({ mark: '@' })
    if (id === 'commands') chat.fill({ mark: '/' })
    if (id === 'history') history(anchor)
  }, [chat, history])
  const viewing = state.viewing && state.subs[state.viewing] ? state.viewing : null
  const launches = useLaunches(state.entries, state.subs)
  const subagents = useMemo(() => ({ subs: state.subs, launches, view: chat.view, busy: state.busy,
    openActivity: chat.openActivity }), [state.subs, launches, chat, state.busy])
  const shown = (viewing ? state.subs[viewing]?.entries : undefined) ?? state.entries
  const work = useMemo(() => workOf({ session: state.session, states: state.states, subs: state.subs, launches,
    entries: state.entries, busy: state.busy }), [state.session, state.states, state.subs, launches, state.entries, state.busy])
  const activity = state.activity ? chainOf(shown, state.activity) : null
  const askedIds = useMemo(() => new Set(state.asks.map((ask) => ask.toolCall.toolCallId)), [state.asks])
  const closeActivity = useCallback(() => chat.openActivity(null), [chat])
  const quiet = state.typed || state.refs.length > 0
  const start = useMemo(() => ({ items, quiet, run }), [items, quiet, run])
  return <PanelHost thread={state.thread} content={(kind, close) => {
    if (kind === 'usage') return <UsageCard {...usage} turn={state.turn}
      refresh={plan?.state === 'ok' ? chat.refreshUsage : undefined}
      onCompact={compact && !state.busy ? () => { close(false); void chat.prompt('/compact') } : undefined} />
    return null
  }}>
    <ChatStyle />
    <ChatActions disabled={!state.linked || state.busy || state.switching || state.configuring}
      fresh={chat.fresh} history={history} lead={activity
        ? <ActivityTrail chain={activity} running={state.busy} askedIds={askedIds} close={closeActivity} />
        : viewing && <SubagentTrail subs={state.subs} viewing={viewing} launches={launches} busy={state.busy}
          view={chat.view} stop={chat.stopSubagent} />} />
    <Subagents.Provider value={subagents}><Terminals.Provider value={chat.terminals}>
    {activity ? <ActivitySteps chain={activity} running={state.busy} askedIds={askedIds} /> :
    <Conversation entries={shown} busy={state.busy} linked={state.linked} switching={state.switching}
      status={state.status} asks={state.asks} thread={state.thread} started={state.started}
      retry={chat.retry} openLink={bridge.openLink} paths={paths} start={viewing ? null : start} />}
    </Terminals.Provider></Subagents.Provider>
    <Composer chat={chat} bridge={bridge} face={face} models={models} usage={usage} asks={state.asks}
      status={state.status} toast={state.toast} commands={state.commands} linked={state.linked}
      switching={state.switching} busy={state.busy} stopping={state.stopping} configuring={state.configuring}
      focus={state.focus} fresh={!state.session || state.unsent} queue={state.queue} paused={state.paused}
      context={context} above={<BackgroundStrip rows={work} view={chat.view} openActivity={chat.openActivity} stop={chat.stopSubagent} />} />
    <DropLine over={over} />
  </PanelHost>
}

//! The composer owns the draft's words and selection; the session keeps its refs (`context.ts`)
//! and receives both as a message. It is the pane's foot: the queue over it, then its frame with
//! the suggestions, the chips of the draft's context, the field and the foot row (`+`, mode,
//! model, tags, the usage ring and Send, `foot.tsx`).
import React, { memo, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import type { AvailableCommand } from '@localix-ai/localixd-sdk'
import { Toast } from '../shared/toast'
import type { Bridge } from './app'
import type { ChatState, Status as StatusLine } from './chat-state'
import type { Fill } from './context'
import { errorSummary } from './errors'
import { Foot, type FootProps } from './foot'
import type { GlyphTable } from './glyph-table'
import type { FootFace } from './model-face'
import { Action, Icon } from './primitives'
import { ContextRow, useAcross, type Implicit } from './context-row'
import { Pills } from './pills'
import type { Ref } from './prompt-blocks'
import type { Ask } from './protocol'
import type { Queued } from './queue'
import { Queue } from './queue-strip'
import type { Chat } from './session'
import type { Sources } from './sources'
import { Suggestions, useSuggestions } from './suggestions'
import { UsageButton, type Usage } from './usage'

const permissionOrder = ['reject_once', 'reject_always', 'allow_always', 'allow_once']

/** What a permission's call was given that the question shows, each field read for what it is. */
interface Input {
  readonly command?: unknown
  readonly file_path?: unknown
  readonly path?: unknown
  readonly url?: unknown
}
const inputOf = (value: unknown): Input => (typeof value === 'object' && value !== null ? value : {})

function Permissions({ asks, answer }: { asks: readonly Ask[]; answer: Chat['answer'] }) {
  return <div id="asks">{asks.map(({ id, toolCall, options }) => {
    const title = toolCall.title || 'go on'
    const input = inputOf(toolCall.rawInput)
    const detail = input.command || input.file_path || input.path || input.url
    const choices = [...options].sort((a, b) => permissionOrder.indexOf(a.kind) - permissionOrder.indexOf(b.kind))
    return <div className="ask" role="group" aria-label={`The agent asks to ${title}`} key={String(id)}>
      <small>The agent asks to</small><p>{title}</p>
      {detail ? <pre>{String(detail)}</pre> : null}
      <div className="do">{choices.map((choice) =>
        <button type="button" key={choice.optionId} className={`btn${choice.kind === 'allow_once' ? ' go' : ''}`}
          onClick={() => answer(id, { outcome: 'selected', optionId: choice.optionId })}>{choice.name}</button>
      )}</div>
    </div>
  })}</div>
}

// How far a long step has come, as a thin line under its words: the text's colour, never the
// accent, since nothing here is for the person to press.
function Progress({ done, total }: { done: number; total: number }) {
  const part = total ? Math.min(done / total, 1) : 0
  return <span className="progress" role="progressbar" aria-label="Progress" aria-valuemin={0}
    aria-valuemax={total} aria-valuenow={done}><i style={{ width: `${Math.max(part, 0.04) * 100}%` }} /></span>
}

/** What the status says, one line that scrolls sideways (`across`) however long it is. */
function Words({ status }: { status: StatusLine }) {
  const row = useAcross<HTMLSpanElement>()
  return <span ref={row} className="words across"><b>{status.words}</b>
    {status.code && <> <code>{status.code}</code></>}
    {status.detail && <span> {status.detail}</span>}
    {status.command && <span> Or in a terminal: <code>{status.command}</code></span>}
  </span>
}

function Status({ status }: { status: StatusLine | null }) {
  return <div className="status" id="status" data-on={status ? '' : undefined} aria-live="polite"><div>
    {status && <div className="row" role={status.tone === 'bad' ? 'alert' : 'status'}>
      <Icon name={status.icon} className={status.tone} />
      <Words status={status} />
      <span className="acts">{status.actions?.map(([label, icon, run]) =>
        <Action key={label} label={label} icon={icon} run={run} />)}</span>
      {status.progress && <Progress {...status.progress} />}
    </div>}
  </div></div>
}

/** What Send does now: nothing (off), send, queue behind the working agent, or stop it. */
/** What Send does now. */
export type SendState = 'off' | 'send' | 'queue' | 'stop'

/** What Send reads: whether the agent works or stops, whether the field is off, and whether
 *  there is anything to send. */
interface SendFacts {
  readonly busy: boolean
  readonly stopping: boolean
  readonly blocked: boolean
  readonly text: boolean
}

export function sendState({ busy, stopping, blocked, text }: SendFacts): SendState {
  if (blocked || stopping) return 'off'
  if (busy) return text ? 'queue' : 'stop'
  return text ? 'send' : 'off'
}
const sendLook: Readonly<Record<SendState, readonly [label: string, tip: string, glyph: string]>> = {
  off: ['Send', 'Send', 'send'], send: ['Send', 'Send (Return)', 'send'],
  queue: ['Queue', 'Queue (Return)', 'queue'], stop: ['Stop', 'Stop (Esc)', 'stop'],
}

function fit(node: HTMLTextAreaElement) {
  node.style.height = '0'
  node.style.height = `${node.scrollHeight}px`
}

/** The draft with `mark` (`@` or `/`) typed for the "+" menu: `@` at the caret, a space before
 *  it after a word; `/` at the start, where commands are read. The new draft and its caret. */
export function typed(draft: string, caret: number, mark: string): [string, number] {
  if (mark === '/') return draft.startsWith('/') ? [draft, 1] : [`/${draft}`, 1]
  const space = caret > 0 && !/\s/.test(draft.charAt(caret - 1)) ? ' ' : ''
  return [`${draft.slice(0, caret)}${space}@${draft.slice(caret)}`, caret + space.length + 1]
}

/** What the draft is given besides its words: its chips, the editor's file, the pictures, the
 *  session's folder, what to put in the field, and the sources to attach. */
export interface DraftContext {
  readonly refs: readonly Ref[]
  readonly implicit: Implicit | null
  readonly glyphs: GlyphTable | null
  readonly folder: string
  readonly fill: Fill | null
  readonly sources: Sources
}

/** The foot row as the composer is given it; the field adds the chip, `+` and whether it is off. */
type FootGiven = Pick<FootProps, 'face' | 'models' | 'native' | 'choose'>

/** The field's part of the composer's props: the chat's state it reads. */
interface FieldState {
  readonly commands: readonly AvailableCommand[]
  readonly status: StatusLine | null
  readonly linked: boolean
  readonly switching: boolean
  readonly busy: boolean
  readonly stopping: boolean
  readonly configuring: boolean
  /** A count that moves the keys to the field each time it changes. */
  readonly focus: number
  /** A new chat: the field's words invite the first message. */
  readonly fresh: boolean
  readonly queue: readonly Queued[]
  readonly paused: boolean
  readonly context: DraftContext
}

interface FieldProps extends FieldState {
  readonly chat: Chat
  /** What runs in the background, over what is typed. */
  readonly above: ReactNode
  readonly foot: FootGiven
  readonly usage: Usage
}

function Field({ chat, above, commands, status, linked, switching, busy, stopping, configuring, focus, fresh,
  queue, paused, foot, usage, context }: FieldProps) {
  const [draft, setDraft] = useState('')
  const input = useRef<HTMLTextAreaElement>(null)
  const chip = useRef<HTMLButtonElement>(null)
  const selection = useRef<number | null>(null)
  const reread = useRef(false)
  const focused = useRef(focus)
  const disabled = !linked || switching
  const menu = useSuggestions({
    input, chat, known: commands, enabled: !disabled, sources: context.sources,
    replace(text, caret) { selection.current = caret; setDraft(text) },
    attach(ref) {
      chat.attach([ref.kind === 'context' || ref.kind === 'image' ? ref
        : { ...ref, path: `${context.folder.replace(/\/+$/, '')}/${ref.path}` }])
    },
  })
  // The "+" menu types a mark into the field and opens its list, as typing it would.
  const insert = (mark: string) => {
    const node = input.current
    if (!node) return
    const [text, caret] = typed(node.value, node.selectionStart ?? node.value.length, mark)
    selection.current = caret
    reread.current = true
    setDraft(text)
    node.focus()
  }
  // The field is as tall as its text, from two lines up to its greatest height (the style's
  // min and max), then it scrolls; a new width wraps the text again.
  useLayoutEffect(() => {
    const node = input.current
    if (!node) return
    if (selection.current !== null) {
      node.setSelectionRange(selection.current, selection.current)
      selection.current = null
    }
    fit(node)
    if (reread.current) { reread.current = false; menu.refresh() }
  }, [draft])
  useLayoutEffect(() => {
    const node = input.current
    if (!node) return
    let width = node.clientWidth
    const observer = new ResizeObserver(([entry]) => {
      if (!entry || entry.contentRect.width === width) return
      width = entry.contentRect.width
      fit(node)
    })
    observer.observe(node)
    return () => observer.disconnect()
  }, [])
  useLayoutEffect(() => {
    if (focused.current !== focus) {
      focused.current = focus
      input.current?.focus()
    }
  }, [focus])
  // The start page and a drop put something in the field (a mark that opens its list, or words)
  // and give it the keys.
  const filled = useRef(context.fill?.n)
  useLayoutEffect(() => {
    const fill = context.fill
    if (!fill || filled.current === fill.n) return
    filled.current = fill.n
    if (fill.mark) return insert(fill.mark)
    if (fill.text) {
      // The words go after what is there, the caret at their end.
      const now = input.current?.value ?? ''
      const text = now.trim() ? `${now}\n${fill.text}` : fill.text
      selection.current = text.length
      setDraft(text)
    }
    input.current?.focus()
  }, [context.fill])
  useEffect(() => { chat.typed(!!draft.trim()) }, [draft, chat])
  const text = !!draft.trim() || context.refs.length > 0
  const state = sendState({ busy, stopping, blocked: disabled || configuring, text })
  const submit = () => {
    if (state === 'stop') return chat.stop()
    if (state === 'off') return
    menu.shut()
    setDraft('')
    const refs = chat.take()
    if (state === 'queue') chat.enqueue(draft, refs)
    else chat.prompt({ text: draft, refs })
  }
  function key(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return
    if (e.metaKey && e.key === '.' && chip.current) {
      // ⌘. opens the model's menu from its chip; the field keeps the focus behind it.
      e.preventDefault()
      menu.shut()
      foot.native(chip.current, foot.models())
    } else if (menu.key(e)) e.preventDefault()
    else if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      if (state !== 'stop') submit()
    } else if (e.key === 'Escape' && state === 'stop') { e.preventDefault(); chat.stop() }
  }
  const edit = (id: number) => {
    const back = chat.unqueue(id)
    if (!back) return
    if (back.text.trim()) setDraft((now) => now.trim() ? `${now}\n${back.text}` : back.text)
    chat.attach(back.refs)
    input.current?.focus()
  }
  const [label, tip, glyph] = sendLook[state]
  const placeholder = busy ? 'Type to queue…' : fresh ? 'Ask anything — / for commands, @ for files' : 'Reply…'
  return <>
    <Queue queue={queue} paused={paused} edit={edit} remove={chat.unqueue} sendNow={chat.sendNow} merge={chat.mergeQueue}
      resume={chat.resume} />
    <div className="surface" id="surface" onMouseDown={(e) => {
      if (e.target === e.currentTarget || (e.target instanceof Element && e.target.matches('.foot, .pickers'))) {
        e.preventDefault()
        input.current?.focus()
      }
    }}>
      <Status status={status} />
      {above}
      <Suggestions menu={menu} hasCommands={!!commands.length} glyphs={context.glyphs} />
      <ContextRow refs={context.refs} implicit={context.implicit} glyphs={context.glyphs} folder={context.folder}
        reveal={chat.reveal} show={chat.show} detach={chat.detach} toggle={chat.toggleImplicit} />
      <textarea id="input" ref={input} rows={2} value={draft} placeholder={placeholder}
        aria-label="Message" aria-autocomplete="list" aria-controls="inline-list"
        aria-activedescendant={menu.items?.length ? `opt${menu.at}` : undefined} disabled={disabled}
        onChange={(e) => { setDraft(e.target.value); if (!('isComposing' in e.nativeEvent && e.nativeEvent.isComposing)) menu.refresh() }}
        onClick={menu.refresh} onSelect={menu.refresh} onCompositionEnd={menu.refresh} onBlur={menu.shut} onKeyDown={key} />
      <Foot {...foot} chip={chip} insert={insert} disabled={disabled}>
        <UsageButton {...usage} />
        <button id="send" className="btn go ico" type="button" title={tip} aria-label={label} onClick={submit}
          data-state={state} disabled={state === 'off'}>
          <Icon name={glyph} />
        </button>
      </Foot>
    </div>
  </>
}

interface ComposerProps extends FieldState {
  readonly chat: Chat
  readonly bridge: Bridge
  readonly face: FootFace
  readonly models: () => ReturnType<FootProps['models']>
  readonly usage: Usage
  readonly asks: readonly Ask[]
  readonly toast: ChatState['toast']
  readonly above: ReactNode
}

export const Composer = memo(function Composer({ chat, bridge, face, models, usage, asks, toast, above, ...field }: ComposerProps) {
  const { sources } = field.context
  return <div id="dock">
    {toast && <Toast title={toast.label} detail={errorSummary(toast.detail ?? '')}
      glyph={<Icon name="warn" />} dismiss={chat.dismissToast} />}
    <Permissions asks={asks} answer={chat.answer} />
    <Pills git={sources.git} count={sources.changes.count} menu={bridge.menuUnder} act={chat.git} show={chat.show} />
    <Field chat={chat} {...field} usage={usage} above={above}
      foot={{ face, models, native: bridge.menu, choose: chat.choose }} />
  </div>
})

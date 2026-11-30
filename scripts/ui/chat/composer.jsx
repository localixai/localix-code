//! The composer owns the draft's words and selection; the session keeps its refs (`context.js`)
//! and receives both as a message. It is the pane's foot: the queue over it, then its frame with
//! the suggestions, the chips of the draft's context, the field and the foot row (`+`, mode,
//! model, tags, the usage ring and Send, `foot.jsx`).
import React, { memo, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Toast } from '../shared/toast'
import { errorSummary } from './errors'
import { Foot } from './foot'
import { Action, Icon } from './primitives'
import { ContextRow, useAcross } from './context-row'
import { Pills } from './pills'
import { Queue } from './queue-strip'
import { Suggestions, useSuggestions } from './suggestions'
import { UsageButton } from './usage'

const permissionOrder = ['reject_once', 'reject_always', 'allow_always', 'allow_once']

function Permissions({ asks, answer }) {
  return <div id="asks">{asks.map(({ id, toolCall, options = [] }) => {
    const title = toolCall?.title || 'go on'
    const input = toolCall?.rawInput || {}
    const detail = input.command || input.file_path || input.path || input.url
    const choices = [...options].sort((a, b) => permissionOrder.indexOf(a.kind) - permissionOrder.indexOf(b.kind))
    return <div className="ask" role="group" aria-label={`The agent asks to ${title}`} key={id}>
      <small>The agent asks to</small><p>{title}</p>
      {detail && <pre>{String(detail)}</pre>}
      <div className="do">{choices.map((choice) =>
        <button type="button" key={choice.optionId} className={`btn${choice.kind === 'allow_once' ? ' go' : ''}`}
          onClick={() => answer(id, { outcome: 'selected', optionId: choice.optionId })}>{choice.name}</button>
      )}</div>
    </div>
  })}</div>
}

// How far a long step has come, as a thin line under its words: the text's colour, never the
// accent, since nothing here is for the person to press.
function Progress({ done, total }) {
  const part = total ? Math.min(done / total, 1) : 0
  return <span className="progress" role="progressbar" aria-label="Progress" aria-valuemin={0}
    aria-valuemax={total} aria-valuenow={done}><i style={{ width: `${Math.max(part, 0.04) * 100}%` }} /></span>
}

/** What the status says, one line that scrolls sideways (`across`) however long it is. */
function Words({ status }) {
  const row = useAcross()
  return <span ref={row} className="words across"><b>{status.words}</b>
    {status.code && <> <code>{status.code}</code></>}
    {status.detail && <span> {status.detail}</span>}
    {status.command && <span> Or in a terminal: <code>{status.command}</code></span>}
  </span>
}

function Status({ status }) {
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
export function sendState({ busy, stopping, blocked, text }) {
  if (blocked || stopping) return 'off'
  if (busy) return text ? 'queue' : 'stop'
  return text ? 'send' : 'off'
}
const sendLook = {
  off: ['Send', 'Send', 'send'], send: ['Send', 'Send (Return)', 'send'],
  queue: ['Queue', 'Queue (Return)', 'queue'], stop: ['Stop', 'Stop (Esc)', 'stop'],
}

function fit(node) {
  node.style.height = '0'
  node.style.height = `${node.scrollHeight}px`
}

/** The draft with `mark` (`@` or `/`) typed for the "+" menu: `@` at the caret, a space before
 *  it after a word; `/` at the start, where commands are read. The new draft and its caret. */
export function typed(draft, caret, mark) {
  if (mark === '/') return draft.startsWith('/') ? [draft, 1] : [`/${draft}`, 1]
  const space = caret > 0 && !/\s/.test(draft[caret - 1]) ? ' ' : ''
  return [`${draft.slice(0, caret)}${space}@${draft.slice(caret)}`, caret + space.length + 1]
}

function Field({ chat, above, commands, status, linked, switching, busy, stopping, configuring, focus, fresh,
  queue, paused, foot, usage, context }) {
  const [draft, setDraft] = useState('')
  const input = useRef(null)
  const chip = useRef(null)
  const selection = useRef(null)
  const reread = useRef(false)
  const focused = useRef(focus)
  const disabled = !linked || switching
  const menu = useSuggestions({
    input, chat, known: commands, enabled: !disabled, sources: context.sources,
    replace(text, caret) { selection.current = caret; setDraft(text) },
    attach(ref) {
      chat.attach([ref.kind === 'context' ? ref : { ...ref, path: `${context.folder.replace(/\/+$/, '')}/${ref.path}` }])
    },
  })
  // The "+" menu types a mark into the field and opens its list, as typing it would.
  const insert = (mark) => {
    const node = input.current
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
    if (selection.current !== null) {
      node.setSelectionRange(selection.current, selection.current)
      selection.current = null
    }
    fit(node)
    if (reread.current) { reread.current = false; menu.refresh() }
  }, [draft])
  useLayoutEffect(() => {
    const node = input.current
    let width = node.clientWidth
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width === width) return
      width = entry.contentRect.width
      fit(node)
    })
    observer.observe(node)
    return () => observer.disconnect()
  }, [])
  useLayoutEffect(() => {
    if (focused.current !== focus) {
      focused.current = focus
      input.current.focus()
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
      const now = input.current.value
      const text = now.trim() ? `${now}\n${fill.text}` : fill.text
      selection.current = text.length
      setDraft(text)
    }
    input.current.focus()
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
  function key(e) {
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
  const edit = (id) => {
    const back = chat.unqueue(id)
    if (!back) return
    if (back.text.trim()) setDraft((now) => now.trim() ? `${now}\n${back.text}` : back.text)
    chat.attach(back.refs)
    input.current.focus()
  }
  const [label, tip, glyph] = sendLook[state]
  const placeholder = busy ? 'Type to queue…' : fresh ? 'Ask anything — / for commands, @ for files' : 'Reply…'
  return <>
    <Queue queue={queue} paused={paused} edit={edit} remove={chat.unqueue} sendNow={chat.sendNow} merge={chat.mergeQueue}
      resume={chat.resume} />
    <div className="surface" id="surface" onMouseDown={(e) => {
      if (e.target === e.currentTarget || e.target.matches('.foot, .pickers')) {
        e.preventDefault()
        input.current.focus()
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
        onChange={(e) => { setDraft(e.target.value); if (!e.nativeEvent.isComposing) menu.refresh() }}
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

export const Composer = memo(function Composer({ chat, bridge, face, models, usage, asks, toast, above, ...field }) {
  const { sources } = field.context
  return <div id="dock">
    {toast && <Toast title={toast.label} detail={errorSummary(toast.detail)}
      glyph={<Icon name="warn" />} dismiss={chat.dismissToast} />}
    <Permissions asks={asks} answer={chat.answer} />
    <Pills git={sources.git} count={sources.changes.count} menu={bridge.menuUnder} act={chat.git} show={chat.show} />
    <Field chat={chat} {...field} usage={usage} above={above}
      foot={{ face, models, native: bridge.menu, choose: chat.choose }} />
  </div>
})

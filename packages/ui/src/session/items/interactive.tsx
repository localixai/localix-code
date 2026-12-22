/**
 * What the agent's reply may ask the person to work, drawn by flowdown instead of shown as its
 * source, and in no other text (`markdown.tsx`): questions with a right answer, choices with none
 * and flash cards (```quiz, ```ask, ```cards), and Generative Markdown's widgets (cards,
 * checklists, switches, sliders, figures, forms).
 *
 * What comes back goes to the agent as the person's next message, in the chat the reply is in:
 * an ```ask answered to its end (its answers as the short list a model reads), and a widget's
 * `send` (its words, then the values it names). A quiz's answers stay on the page. Nothing else a
 * reply does reaches the host: its one action is Copy. What the person set is kept for the page's
 * life by reply and by form, so a reply scrolled out and back, or drawn again, is as they left it.
 */
import type { QuizAnswer, QuizForm, QuizKind, QuizResult } from '@localix-ai/flowdown/quiz'
import { answerText, quiz } from '@localix-ai/flowdown/quiz'
import { QuizProvider, quizComponents } from '@localix-ai/flowdown/quiz/react'
import { show, widgets } from '@localix-ai/flowdown/widgets'
import type { Value, WidgetEvent } from '@localix-ai/flowdown/widgets'
import { WidgetsProvider, widgetsComponents } from '@localix-ai/flowdown/widgets/react'
import type { ReactNode } from 'react'

import { useOptionalHost } from '../../host.tsx'
import { newPromptKey } from '../../lib/prompt-key.ts'
import { useMaybeSessionScope } from '../session-context.tsx'

/** Read once, as module constants: a new extension each render would read every block again. */
export const INTERACTIVE_EXTENSIONS = [quiz(), widgets()]
export const INTERACTIVE_COMPONENTS = { ...quizComponents, ...widgetsComponents }

/** The forms' answers and the replies' values, for the page's life. */
const answersByForm: Record<string, readonly QuizAnswer[]> = {}
const valuesByReply = new Map<string, Record<string, Value>>()

/** One kind of a reply's event. */
type Of<T extends WidgetEvent['type']> = Extract<WidgetEvent, { type: T }>

/** A widget's `send` as one message: its words, then each value it names. */
function sentText(event: Of<'send'>): string {
  const data = Object.entries(event.data ?? {})
  if (data.length === 0) return event.text
  return [event.text, '', ...data.map(([name, value]) => `- ${name}: ${show(value)}`)].join('\n')
}

/** Which forms answer the agent: an ```ask is a choice it waits on; a quiz and cards are the person's. */
const ANSWERS_AGENT: { readonly [K in QuizKind]: boolean } = {
  ask: true,
  quiz: false,
  cards: false,
}

/** An answered ```ask as the person's message; a quiz or a card deck sends nothing. */
function askText(result: QuizResult, form: QuizForm): string | null {
  return ANSWERS_AGENT[form.kind] ? answerText(form, result.answers) : null
}

/** What each event a reply lets through does: a send is the person's message, Copy copies. */
const ON_EVENT: {
  readonly [T in WidgetEvent['type']]: (event: Of<T>, send: (text: string) => void) => void
} = {
  send: (event, send) => send(sentText(event)),
  action: (event) => {
    if (event.name === 'copy') void navigator.clipboard?.writeText(show(event.args[0] ?? ''))
  },
  state: () => undefined,
}

function onEvent(event: WidgetEvent, send: (text: string) => void): void {
  ;(ON_EVENT[event.type] as (event: WidgetEvent, send: (text: string) => void) => void)(event, send)
}

export function Interactive(props: { readonly reply: string; readonly children: ReactNode }) {
  const { reply, children } = props
  const host = useOptionalHost()
  const scope = useMaybeSessionScope()
  const send = (text: string) => {
    if (host === null || scope === null || text.trim() === '') return
    host.post({
      type: 'prompt',
      session: scope.id,
      key: newPromptKey(),
      parts: [{ kind: 'text', text }],
    })
  }
  return (
    <QuizProvider
      answers={answersByForm}
      onAnswer={(answer, form) => {
        const others = (answersByForm[form.id] ?? []).filter((one) => one.index !== answer.index)
        answersByForm[form.id] = [...others, answer]
      }}
      onComplete={(result, form) => {
        const text = askText(result, form)
        if (text !== null) send(text)
      }}
    >
      <WidgetsProvider
        reply={reply}
        state={valuesByReply.get(reply) ?? {}}
        policy={{ actions: ['copy'] }}
        onStateChange={(state) => {
          valuesByReply.set(reply, state)
        }}
        onEvent={(event) => onEvent(event, send)}
      >
        {children}
      </WidgetsProvider>
    </QuizProvider>
  )
}

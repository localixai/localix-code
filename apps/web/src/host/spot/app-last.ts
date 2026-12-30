/**
 * That a call completes what was asked (`last`), wherever the agent says it: beside its steps or in the last of them. It is
 * for the window that shows the chat, and the hands are not told of it.
 */
type Input = Readonly<Record<string, unknown>>

const isStep = (step: unknown): step is Input =>
  typeof step === 'object' && step !== null && !Array.isArray(step)

const stepsOf = ({ steps }: Input): readonly unknown[] => (Array.isArray(steps) ? steps : [])

export function isLast(input: Input): boolean {
  const end = stepsOf(input).at(-1)
  return input['last'] === true || (isStep(end) && end['last'] === true)
}

const bare = (input: Input): Input =>
  Object.fromEntries(Object.entries(input).filter(([name]) => name !== 'last'))

/** The call without it. */
export function withoutLast(input: Input): Input {
  const steps = stepsOf(input)
  const call = bare(input)
  return steps.length === 0
    ? call
    : { ...call, steps: steps.map((step) => (isStep(step) ? bare(step) : step)) }
}

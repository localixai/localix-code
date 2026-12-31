/** The places the catalogue opens the window over other apps in, and the answers it draws there. */
import type { Look } from '@localix-code/ui'

type Path = Look['spot']['path']
const look = (
  app: readonly [string, string],
  title: string,
  path: Path,
  {
    text = '',
    fields = 1,
    selected = '',
  }: { readonly text?: string; readonly fields?: number; readonly selected?: string } = {},
): Look => ({
  text,
  window: title,
  spot: {
    app: { id: app[0], name: app[1] },
    window: { title, file: null, address: null },
    path,
    chosen: { text: selected, editable: true, files: [], rows: 0 },
    fields,
  },
})
const field = (name: string, value: string): Path => [
  { part: 'text', name, value, can: ['write'] },
  { part: 'page', name: '', value: null, can: [] },
  { part: 'window', name: '', value: null, can: [] },
]

const MAIL = ['com.apple.mail', 'Mail'] as const
const SAFARI = ['com.apple.Safari', 'Safari'] as const
const TYPED =
  'i has recieved the invoice yesterday, thanks! Can you send me teh second one to? I would like to pay both this week.'
export const typed = look(MAIL, 'Re: Invoices for November', field('Message', TYPED), {
  text: TYPED,
})
export const blank = look(
  ['com.tinyspeck.slackmacgap', 'Slack'],
  'design',
  field('Message to design', ''),
)
export const form = look(
  SAFARI,
  'Company registration',
  [
    { part: 'line', name: 'Company name', value: '', can: ['write'] },
    { part: 'form', name: 'Registration', value: null, can: [] },
    { part: 'page', name: '', value: null, can: [] },
  ],
  { fields: 9 },
)
/** An app that has not told of itself yet. */
export const late: Look = { ...look(SAFARI, '', []), window: '', late: true }
const page: Path = [{ part: 'page', name: '', value: null, can: [] }]
export const chosen = look(SAFARI, 'Company registration', page, {
  selected: 'Two directors, each with a passport number',
})
export const picture = look(['com.apple.Preview', 'Preview'], 'plan-3.png', [
  { part: 'picture', name: '', value: null, can: [] },
])

export const FIXED =
  '1| I have received the invoice yesterday, thanks! Can you send me the second one, too? I would like to pay both this week.'
export const REPLY =
  'A landing page is €1,150 and takes 9 working days. With the rush option it’s €1,495, in about 5.'
export const SAYS = `The page asks for what a company needs to be entered in the register:

- **Company name**, checked against the register as you type
- **Two directors**, each with a passport number
- **A registered address**, which cannot be a post box

You can save it half filled in: a draft is kept for 30 days.`

export const POST = `Here is the post. The title goes first:

\`\`\`insert
New prices, and why they went down
\`\`\`

And the text:

\`\`\`insert
A landing page is now €1,150 and takes nine working days. We build them faster than a year ago, so they cost less.
\`\`\`

Post it from your own account?`

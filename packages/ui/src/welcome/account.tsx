/**
 * The welcome's first step where a host offers an account, drawn as the other steps are: a
 * picture in line (the account in the middle, the four places around it at the corners, dots
 * running along the links to it), a title, one sentence, what it gives, then each way to sign in
 * as a card with its mark, in the text's colour.
 * Signing in is never asked for: the foot's Not now goes on without it, and a host that offers no
 * account has no such step.
 */
import { Icon } from '../icons/icon.tsx'

/** The ways a host may offer to sign in, in the order they are drawn. */
export const SIGN_IN_WAYS = ['github', 'google'] as const
export type SignInWay = (typeof SIGN_IN_WAYS)[number]

/** What a host that offers an account gives the welcome: its ways, and how to start one. */
export interface SignIn {
  readonly ways: readonly SignInWay[]
  readonly start: (way: SignInWay) => void
}

const WAY_NAMES: { readonly [W in SignInWay]: string } = {
  github: 'GitHub',
  google: 'Google',
}

const POINTS = [
  'Your chats and agents in every place you use',
  'Start on the computer, go on from your phone',
  'Everything works without one too',
] as const

/** What tells a small place apart, as the places' own pictures do: the app's three dots, the
 *  editor's bar of views, the browser's tab. */
type Look = 'app' | 'editor' | 'browser'

/**
 * The account picture's geometry, in the proportions of the places' own pictures: a window is
 * 184 by 108 there and 46 by 27 here, the phone 56 by 108 there and 24 by 46 here. The four
 * stand at the corners of a 2 by 2, each at its column's left edge as the cards are, the phone
 * centred on its row; the account's ring is in the middle.
 */
const WINDOW = { w: 46, h: 27 } as const
const PHONE = { w: 24, h: 46 } as const
const COLUMNS = [14, 140] as const
const ROWS = [14, 79] as const
const ACCOUNT = { x: 100, y: 60, r: 20 } as const

/** A small window: its frame, its bar, its look and two lines of text. */
function Place(props: { readonly x: number; readonly y: number; readonly look: Look }) {
  const { x, y, look } = props
  const { w, h } = WINDOW
  const left = look === 'editor' ? x + 12 : x + 6
  return (
    <>
      <rect className="lx-pic-frame" x={x} y={y} width={w} height={h} rx={4} pathLength={1} />
      <line className="lx-pic-faint" x1={x} x2={x + w} y1={y + 7} y2={y + 7} />
      {look === 'app'
        ? [5, 9, 13].map((dx) => (
            <circle key={dx} className="lx-pic-dot" cx={x + dx} cy={y + 3.5} r={1.2} />
          ))
        : null}
      {look === 'editor' ? (
        <line className="lx-pic-faint" x1={x + 8} x2={x + 8} y1={y + 7} y2={y + h} />
      ) : null}
      {look === 'browser' ? (
        <rect className="lx-pic-tab" x={x + 10} y={y + 1.5} width={14} height={4} rx={1.5} />
      ) : null}
      <line className="lx-pic-text" x1={left} x2={x + w - 10} y1={y + 14} y2={y + 14} />
      <line className="lx-pic-text" x1={left} x2={x + w - 18} y1={y + 20.5} y2={y + 20.5} />
    </>
  )
}

/** The small phone, at its column's left edge and centred on the lower row. */
function Phone() {
  const x = COLUMNS[1]
  const y = ROWS[1] + WINDOW.h / 2 - PHONE.h / 2
  return (
    <>
      <rect
        className="lx-pic-frame"
        x={x}
        y={y}
        width={PHONE.w}
        height={PHONE.h}
        rx={5}
        pathLength={1}
      />
      <line className="lx-pic-faint" x1={x + 8} x2={x + 16} y1={y + 5} y2={y + 5} />
      <line className="lx-pic-text" x1={x + 5} x2={x + 19} y1={y + 15} y2={y + 15} />
      <line className="lx-pic-text" x1={x + 5} x2={x + 15} y1={y + 22} y2={y + 22} />
      <rect
        className="lx-pic-composer"
        x={x + 5}
        y={y + PHONE.h - 11}
        width={14}
        height={6}
        rx={2}
      />
    </>
  )
}

/**
 * The links, each from a window's corner that faces the account to just short of its ring:
 * the four are one length and mirror each other, and none crosses into the ring.
 */
function links(): readonly (readonly [number, number, number, number])[] {
  const corners = [
    [COLUMNS[0] + WINDOW.w, ROWS[0] + WINDOW.h],
    [COLUMNS[1], ROWS[0] + WINDOW.h],
    [COLUMNS[0] + WINDOW.w, ROWS[1]],
    [COLUMNS[1], ROWS[1]],
  ] as const
  return corners.map(([cx, cy]) => {
    const dx = ACCOUNT.x - cx
    const dy = ACCOUNT.y - cy
    const length = Math.hypot(dx, dy)
    const [ux, uy] = [dx / length, dy / length]
    const end = ACCOUNT.r + 4
    return [cx + 3 * ux, cy + 3 * uy, ACCOUNT.x - end * ux, ACCOUNT.y - end * uy] as const
  })
}

function AccountPicture() {
  return (
    <svg
      className="lx-pic lx-pic-hero lx-pic-live"
      viewBox="12 12 176 106"
      aria-hidden="true"
      focusable="false"
    >
      <Place x={COLUMNS[0]} y={ROWS[0]} look="app" />
      <Place x={COLUMNS[1]} y={ROWS[0]} look="editor" />
      <Place x={COLUMNS[0]} y={ROWS[1]} look="browser" />
      <Phone />
      <circle className="lx-pic-frame" cx={ACCOUNT.x} cy={ACCOUNT.y} r={ACCOUNT.r} pathLength={1} />
      <circle className="lx-pic-mark" cx={ACCOUNT.x} cy={ACCOUNT.y - 6} r={5} />
      <path
        className="lx-pic-frame"
        d={`M${ACCOUNT.x - 11} ${ACCOUNT.y + 11} a11 10 0 0 1 22 0`}
        pathLength={1}
      />
      {links().map(([x1, y1, x2, y2], index) => (
        <line
          key={index}
          className="lx-pic-link"
          style={{ ['--row' as string]: index }}
          x1={x1}
          x2={x2}
          y1={y1}
          y2={y2}
        />
      ))}
    </svg>
  )
}

/**
 * Each way's own mark, in the text's colour as every glyph here is: GitHub's octocat and
 * Google's G, drawn from their published one-colour forms.
 */
const WAY_MARKS: { readonly [W in SignInWay]: { readonly box: string; readonly d: string } } = {
  github: {
    box: '0 0 16 16',
    d: 'M8 0c4.42 0 8 3.58 8 8a8.013 8.013 0 0 1-5.45 7.59c-.4.08-.55-.17-.55-.38 0-.27.01-1.13.01-2.2 0-.75-.25-1.23-.54-1.48 1.78-.2 3.65-.88 3.65-3.95 0-.88-.31-1.59-.82-2.15.08-.2.36-1.02-.08-2.12 0 0-.67-.22-2.2.82-.64-.18-1.32-.27-2-.27-.68 0-1.36.09-2 .27-1.53-1.03-2.2-.82-2.2-.82-.44 1.1-.16 1.92-.08 2.12-.51.56-.82 1.28-.82 2.15 0 3.06 1.86 3.75 3.64 3.95-.23.2-.44.55-.51 1.07-.46.21-1.61.55-2.33-.66-.15-.24-.6-.83-1.23-.82-.67.01-.27.38.01.53.34.19.73.9.82 1.13.16.45.68 1.31 2.69.94 0 .67.01 1.3.01 1.49 0 .21-.15.45-.55.38A7.995 7.995 0 0 1 0 8c0-4.42 3.58-8 8-8Z',
  },
  google: {
    box: '0 0 24 24',
    d: 'M12.48 10.92v3.28h7.84c-.24 1.84-.853 3.187-1.787 4.133-1.147 1.147-2.933 2.4-6.053 2.4-4.827 0-8.6-3.893-8.6-8.72s3.773-8.72 8.6-8.72c2.6 0 4.507 1.027 5.907 2.347l2.307-2.307C18.747 1.44 16.133 0 12.48 0 5.867 0 .307 5.387.307 12s5.56 12 12.173 12c3.573 0 6.267-1.173 8.373-3.36 2.16-2.16 2.84-5.213 2.84-7.667 0-.76-.053-1.467-.173-2.053H12.48z',
  },
}

function WayMark({ way }: { readonly way: SignInWay }) {
  const mark = WAY_MARKS[way]
  return (
    <svg className="lx-welcome-way-mark" viewBox={mark.box} aria-hidden="true" focusable="false">
      <path d={mark.d} fill="currentColor" />
    </svg>
  )
}

export function Account({ signIn }: { readonly signIn: SignIn }) {
  const ways = SIGN_IN_WAYS.filter((way) => signIn.ways.includes(way))
  return (
    <>
      <AccountPicture />
      <h1 id="lx-welcome-title" className="lx-welcome-title">
        Sign in to Localix
      </h1>
      <p className="lx-welcome-lead">One account for your agents and chats, wherever you work.</p>
      <ul className="lx-welcome-points">
        {POINTS.map((point) => (
          <li key={point}>{point}</li>
        ))}
      </ul>
      <ul className="lx-welcome-ways" aria-label="Ways to sign in">
        {ways.map((way) => (
          <li key={way}>
            <button type="button" className="lx-welcome-way" onClick={() => signIn.start(way)}>
              <WayMark way={way} />
              <span className="lx-welcome-way-name">Continue with {WAY_NAMES[way]}</span>
              <Icon name="move" className="lx-welcome-way-go" />
            </button>
          </li>
        ))}
      </ul>
    </>
  )
}

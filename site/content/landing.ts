import type { Block, Card, LandingContent, Media } from '@/shared/config';

// The landing's words. The design is the template's; this file is the site's. The stills are
// the app's own window; what a terminal shows here was printed by the app, from real calls.
const DOCS = '/docs';
const GITHUB = 'https://github.com/localixai/localix-code';

const terminal = (blocks: Block[], label: string): Media => ({ kind: 'terminal', blocks, label });
/** The window's stills, all of one size (brand/code-landing/scene.mjs takes them from the real
 *  page on one shop's project): what each shows, in words. */
const SHOT = { width: 1920, height: 1200 };
/** The editor's and the browser's pictures, of their own size. */
const PLACE = { width: 1720, height: 1134 };
const SHOTS = {
  window:
    'A Localix Code window on a shop’s project: the project’s files on the left, cart.ts open in the centre with the agent’s promo code on line 20, and on the right the chat where Claude Code read three files, edited two and ran the tests',
  chat: 'A work session’s chat: Claude Code searched the cart’s code, read three files, edited two and ran the tests, then said what changed, with the two changed files and their lines under its answer',
  board: 'The project’s board: cards in Backlog, Todo, Doing, Review and Done, with the agent’s chat beside it',
  git: 'Git beside the chat: the branch’s two changed files on the left and cart.ts’s diff in a tab, the agent’s promo code added to total()',
  chrome:
    'Localix Code in Chrome’s side panel beside a booking form: the agent filled in the form, picked the destination from its list, submitted it, and reports the confirmation the page shows',
  phone: 'Localix Code on an Android phone: the same chat, with the agent’s edits, the test run and the two changed files',
  vscode: 'The same chat in VS Code: the explorer on the left, cart.ts with the agent’s edit in the centre, and the Localix Code chat in the Secondary Side Bar after it edited two files and ran the tests',
  computers:
    'The Computers gallery in Localix Code: connected, offline and remote-access-off machines as cards with live project counts and quick Manage actions',
};
const shot = (name: keyof typeof SHOTS): Media => ({ kind: 'image', src: `/shots/${name}.webp`, alt: SHOTS[name], ...SHOT });

const CARDS: Card[] = [
  {
    tag: 'Yours',
    title: 'Your machine, no model inside',
    text: 'Agents run where your code is. Your projects, terminals and the agents’ sign-ins stay on that machine: the app calls no model itself and keeps no copy of your code.',
    links: [{ href: `${DOCS}/security`, label: 'Security' }],
    media: terminal(
      [
        {
          grid: [
            [['hi', 'The app'], ['dim', 'about 5 MB on macOS, signed and notarized']],
            [['hi', 'Models'], ['dim', 'none inside: it calls no model and knows no agent']],
            [['hi', 'Network'], ['dim', 'localixd on your own user’s socket and the loopback']],
            [['hi', 'License'], ['dim', 'MIT']],
          ],
        },
      ],
      'What the app is made of: about 5 megabytes, no model inside, localixd on your own user’s socket and the loopback, MIT-licensed',
    ),
  },
  {
    tag: 'Agents',
    title: 'The agents you already use',
    text: 'Claude Code, Codex, Antigravity, GitHub Copilot, OpenCode or any ACP agent talks in the chat, on the plan you already pay for. Any other command-line agent runs in a terminal as its maker ships it.',
    links: [{ href: `${DOCS}/agents`, label: 'Connecting agents' }],
    media: shot('chat'),
  },
  {
    tag: 'Sessions',
    title: 'One work session per task',
    text: 'Each task gets its own chat beside its terminals, files and changes. Run several at once, or hand them out as cards of the project’s board; each comes back as you left it.',
    links: [
      { href: `${DOCS}/terminals`, label: 'Terminals and sessions' },
      { href: `${DOCS}/board`, label: 'The board' },
    ],
    media: shot('board'),
  },
  {
    tag: 'Devices',
    title: 'Start on the Mac, look in from your phone',
    text: 'Sign in on another device and choose the machine: the agent keeps working where it runs, and the device you open catches up. Turn on Remote Access on the computer and every device signed in to your account reaches it, with no code; what passes between them is end-to-end encrypted.',
    links: [
      { href: `${DOCS}/devices`, label: 'Connect another device' },
      { href: `${DOCS}/sync`, label: 'How devices sync' },
    ],
    media: shot('phone'),
  },
];

const landing: LandingContent = {
  hero: {
    title: { rest: 'Your coding agents on your machines' },
    lede: 'Run Claude Code, Codex, Antigravity or any ACP agent on your own computer, and work with them from the Mac, a browser, Android, VS Code or Chrome. Your code stays on your machine.',
    under: 'Free and open source, MIT',
    links: [
      { label: 'Get started', href: `${DOCS}/getting-started` },
      { label: 'Open in a browser', href: 'https://code.localix.ai' },
    ],
    picture: {
      src: '/shots/places.webp',
      alt: 'Localix Code on the Mac, in VS Code and on an Android phone, on the same shop’s project, where the agent added a promo code, edited two files and ran the tests, and in Chrome beside a booking form the agent filled in',
      width: 2400,
      height: 1500,
    },
  },
  places: {
    title: 'Where you can work',
    aside: 'Each talks to localixd on the machine that runs your agents',
    items: [
      { name: 'Mac', text: 'Agents, terminals, files, diffs, Git and the project board in one window.', label: 'Download', href: '#start', image: { src: '/shots/window.webp', alt: SHOTS.window, ...SHOT } },
      { name: 'Web', text: 'The same window in any browser, connected to your computers.', label: 'Open code.localix.ai', href: 'https://code.localix.ai', image: { src: '/shots/computers.webp', alt: SHOTS.computers, ...SHOT } },
      { name: 'VS Code', text: 'An agent beside your code, your selection and a failed test.', label: 'Localix Code for VS Code', href: `${DOCS}/vscode`, image: { src: '/shots/vscode.webp', alt: SHOTS.vscode, ...PLACE } },
      { name: 'Chrome', text: 'Ask about the page you are on, and let an agent work in it.', label: 'Localix Code for Chrome', href: `${DOCS}/chrome`, image: { src: '/shots/chrome.webp', alt: SHOTS.chrome, ...PLACE } },
      { name: 'Android', text: 'Agents running on the phone itself, in Ubuntu inside the app.', label: 'Your Android as a server', href: `${DOCS}/android-server`, image: { src: '/shots/phone.webp', alt: SHOTS.phone, ...SHOT } },
    ],
  },
  loop: {
    title: 'Why Localix Code',
    aside: 'Four reasons',
    cards: CARDS,
  },
  docs: { title: 'Documentation' },
  closing: {
    title: 'Start in three steps',
    aside: 'Free · MIT license',
    steps: [
      { title: 'Install', text: `The download, or [one line in a terminal](${DOCS}/mac). The app sets up localixd for you.` },
      { title: 'Sign in and pick an agent', text: `Sign in with GitHub or Google, then pick an agent you already use in the chat’s model picker, or add any ACP agent by its command ([Connecting agents](${DOCS}/agents)).` },
      { title: 'Start a work session', text: 'Open a folder (⌘O) and give the agent a task. Give the next task its own session (⌥⌘N).' },
    ],
    links: [
      { label: 'Get started', href: `${DOCS}/getting-started` },
      { label: 'Open in a browser', href: 'https://code.localix.ai' },
      { label: 'Source on GitHub', href: GITHUB },
    ],
  },
};

export default landing;

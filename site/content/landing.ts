import type { LandingContent } from '@/shared/config';

// The landing's words. The design is the template's; this file is the site's. The live screens
// (public/live/) are the app's own interface, written down from one shop's story by
// `bun run site-frames` in apps/catalog; the stills are the apps' own windows on the same story.
const DOCS = '/docs';
const WINDOW = { width: 1200, height: 640 };
/** What the live screens say as they are pressed, the same story on a phone and in a window. */
const SAYS = {
  moments: {
    work: 'You gave Claude Code a task at your desk. It is writing the tests.',
    ask: 'It needs a yes, and you have left the desk. Press Allow on the phone.',
    run: 'The tests run on your computer. Both screens follow.',
    done: 'All 8 tests pass, and the iPhone shows the new total. Press Review all to read the change.',
    changes: 'This is what it wrote, line by line.',
    refused: 'You said no, so it stopped there. The change is still yours to read.',
    events: 'Whichever chat needs you is listed here.',
    list: 'Every chat on that computer. Open any of them.',
    new: 'A new task starts here, in the same folder.',
    models: 'Any model your plan has, from every agent you use.',
    add: 'Photos and files from any of your devices go in here.',
    'other-0': 'Another chat, finished earlier today.',
    'other-1': 'This one is from yesterday.',
    'other-2': 'This one is from yesterday too.',
    'other-3': 'Last week’s chat, still here.',
  },
  stray: 'That one works in the app. Here, press the one that lights up.',
  again: 'Start over',
};

const landing: LandingContent = {
  hero: {
    title: { rest: 'Start anywhere.\nFinish anywhere.' },
    lede: 'Claude Code, Codex or any other agent, working on your own computer and on the plan you already pay for.',
    live: {
      src: '/live/phone.html#work',
      still: '/live/phone.jpg',
      label: 'Localix Code on a phone: Claude Code added a promo code to a shop’s cart and asks to run the tests. Press Allow to let it.',
      width: 390,
      height: 700,
      says: { ...SAYS, moments: { ...SAYS.moments, changes: 'This is what it wrote, on the phone.' } },
    },
    window: {
      src: '/live/window.html#work',
      still: '/live/window.jpg',
      label: 'The Localix Code window: Claude Code added a promo code to a shop’s cart and asks to run the tests, with the cart’s code and the checkout on an iPhone beside the chat. Press Allow to let it.',
      ...WINDOW,
      says: SAYS,
    },
    works: {
      label: 'Works with',
      items: [
        { name: 'Claude Code', icon: '/agents/claude.svg' },
        { name: 'Codex', icon: '/agents/codex.svg' },
        { name: 'Antigravity', icon: '/agents/antigravity.svg' },
        { name: 'GitHub Copilot', icon: '/agents/github-copilot-cli.svg' },
        { name: 'OpenCode', icon: '/agents/opencode.svg' },
      ],
      more: 'and any ACP agent',
    },
  },
  links: {
    title: 'One task, every place you work',
    lede: 'The agent stays on your computer, and every place sees the same chat. What goes through the relay is sealed at one end and opened at the other.',
    more: { label: 'What the relay can see', href: `${DOCS}/relay#what-the-relay-can-see` },
    computer: { name: 'Your computer', waits: 'Claude Code' },
    relay: 'Relay',
    places: [
      {
        name: 'Mac',
        shape: 'mac',
        relayed: false,
        sends: 'Add a promo code',
        answer: '2 files changed',
        text: 'Give the agent a task at your desk.',
        link: { label: 'The Mac app', href: `${DOCS}/mac` },
      },
      {
        name: 'Any Mac app',
        shape: 'over',
        relayed: false,
        sends: 'Run the tests',
        answer: 'All 214 pass',
        text: 'Press ⌥Space in the app you are in. The chat you have open goes on there, in a small window.',
        link: { label: 'The Mac app', href: `${DOCS}/mac` },
      },
      {
        name: 'VS Code',
        shape: 'code',
        relayed: false,
        sends: 'Round the total',
        answer: 'cart.ts updated',
        text: 'Go on in your editor, with the chat beside the code.',
        link: { label: 'The VS Code extension', href: `${DOCS}/vscode` },
      },
      {
        name: 'Chrome',
        shape: 'chrome',
        relayed: false,
        sends: 'Try the checkout',
        answer: 'SAVE10 works',
        text: 'Ask about the page you are on, or let the agent work in it. For now you build this one from the repository.',
        link: { label: 'The Chrome extension', href: `${DOCS}/chrome` },
      },
      {
        name: 'Obsidian',
        shape: 'notes',
        relayed: false,
        sends: 'Sum up this note',
        answer: 'Summary added',
        text: 'Work on your notes with the agent beside them.',
        link: { label: 'The Obsidian plugin', href: `${DOCS}/obsidian` },
      },
      {
        name: 'Figma',
        shape: 'design',
        relayed: false,
        sends: 'Build this frame',
        answer: 'signin.tsx added',
        text: 'Turn the frame you select into code, or have a new screen drawn.',
        link: { label: 'The Figma plugin', href: `${DOCS}/figma` },
      },
      {
        name: 'Phone',
        shape: 'phone',
        relayed: true,
        sends: 'Allow bun test',
        answer: '8 tests pass',
        text: 'Answer from the sofa when the agent needs a yes.',
        link: { label: 'On a phone', href: `${DOCS}/phone` },
      },
      {
        name: 'Browser',
        shape: 'web',
        relayed: true,
        sends: 'Commit it',
        answer: 'Committed',
        text: 'Open the same chat on any other computer. Nothing to install there.',
        link: { label: 'In a browser', href: `${DOCS}/web` },
      },
    ],
  },
  closing: {
    title: 'Start in three steps',
    steps: [
      { title: 'Install', text: 'On the computer where your projects are.' },
      { title: 'Pick an agent', text: `Choose one you already use, or [add any ACP agent](${DOCS}/agents) by its command.` },
      { title: 'Give it a task', text: 'Open a folder and say what you want. Sign in when you want your other devices to reach it.' },
    ],
    links: [],
  },
};

export default landing;

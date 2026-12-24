# The chat of Localix Code in another app

One page that puts the chat beside your app's own screens: the same chat as in the window, the editor and the browser, with your agents, their history and their questions. The app gives it a way to [localixd](../../localixd/README.md), says which screen the person looks at, and may give the agent tools of its own.

![An orders screen of a small coffee shop with the chat on its right: the agent says why order 1042 is late, the order itself attached to the question](../../site/public/shots/embed.webp)

It is for the lab's own apps, is not on npm, and its protocol may change with any version.

## What the app does, and what the page does

| The app | The page |
| --- | --- |
| Starts `localixd acp`, or reaches one that runs, and carries its messages | Draws the chat and runs the client |
| Names the screen in sight, and gives its text when a message takes it | Offers that screen as the message's context |
| Names the programs that serve its tools | Gives them to each session's agent |
| Opens links, copies text, shows a screen whose chip was pressed | Says which chat is in sight and whether its agent works or waits |

## Put it in a frame

1. Build it: `bun run --cwd apps/embed build` writes `dist/`, and `bun run --cwd apps/embed pack` a tarball with the protocol's types for an app outside this repository.
2. Serve `dist/index.html` from the app's own origin, in an `<iframe>`. The page speaks to no other origin.
3. When it posts `READY`, answer with a `MessagePort` and `Start`: the client's name, the folder chats start in, the look, the tools and the chat to open.
4. From then on both speak over the port. For each `connect`, open a connection to localixd and answer `open`; pass `say` to it and send back each line as `said`.

```ts
import { READY, START } from '@localix-code/embed/protocol'

addEventListener('message', (event) => {
  if (event.source !== frame.contentWindow || event.data?.type !== READY) return
  const { port1, port2 } = new MessageChannel()
  port1.onmessage = ({ data }) => hear[data.type]?.(data)
  frame.contentWindow.postMessage({ type: START, start }, origin, [port2])
  port1.postMessage({ type: 'screen', screen: { at: 'order/1042', label: 'Order #1042' } })
})
```

Every message, with what it is for, is in [`src/protocol.ts`](src/protocol.ts).

---

[How the clients are built](../../docs/client-architecture.md) · [MIT License](../../LICENSE)

# How Localix Code for Figma is built

What a person is told of it is in [the README](README.md).

```sh
bun run --cwd apps/figma build      # dist/: manifest.json, code.js, ui.html
LOCALIXD_PORT=7797 bun run --cwd apps/figma build   # build/port-7797/, for a localixd on another port
```

Then in Figma's desktop app: Plugins → Development → Import plugin from manifest…, `dist/manifest.json`.

Figma runs a plugin in two halves that share nothing but messages (`src/bridge.ts`):

- `src/plugin` stands at the file, with no window and no network: it reads layers, draws pictures of
  them, draws and changes them (`draw.ts`, `look.ts`), and keeps what it is given in Figma's storage.
  `src/design` has what needs no Figma, so it is tested without: layers written in words, and what an
  agent asks to be drawn read whole before the file is touched.
- `src/page` is the chat, the shared client and ui, in a frame whose origin is `null`. Such a page
  has no storage of its own, no clipboard, no WebCrypto (Figma's frame is no secure context: the link
  is sealed by `scriptCrypto`, held to the same vectors), and no origin `localixd` could let in: any site can make
  itself one. So it does not come in by the TCP port's token and `allowed_origins`, but by
  `/v1/local`, where a stream's handshake is its whole admission (localixd `docs/link.md`, "The same
  stream on this machine"): `packages/transport-relay` pairs it by a code once (`pairThisComputer`)
  and opens to the pinned key after (`pairedTransport`).

The manifest's one allowed address and the port the page is told are the same line of
`manifest.json`; the build stops when it is anything but one port of `localhost`. Its `id` is a
placeholder until Figma gives one as the plugin is published; what is kept between two openings is
kept under it, so a new one asks for a code again.

---
name: board
description: "Plan and track work on a kanban board the person watches in the llxcode window (Backlog, Todo, Doing, Review, Done, Discarded), and hand cards to subagents: for a task of several parts, work the person wants to follow or accept piece by piece, or parallel subagents that must not do the same thing twice."
user-invocable: false
allowed-tools: Bash(llxcode window:*), Bash(llxcode guide:*)
---

# llxcode: the board

The project's open cards, as they are now (nothing: none open):

!`llxcode window --board 2>&1`

```sh
llxcode window '{"action": "open", "kind": "board"}'
llxcode window '{"action": "interact", "tab": "b1", "op": "add", "cards": [{"title": "Cart button overlaps on mobile", "note": "Done when it does not overlap at iPhone SE."}]}'
llxcode window '{"action": "interact", "tab": "b1", "op": "take", "card": "c3"}'
llxcode window '{"action": "interact", "tab": "b1", "op": "review", "card": "c3", "note": "Moved the button to a sticky footer; checked at iPhone SE and Pixel 8."}'
```

One card in Doing each; only the person accepts into Done. Subagents: start one `llxcode:worker`
per card that touches its own files, its prompt naming the card and its name on the board ("take
c3; your name on the board: cart-button"). `llxcode guide board` has the columns, every op, how
to plan cards and hand them to workers.

# The board

The project's kanban: Backlog, Todo, Doing, Review, Done and Discarded. You hand cards to agents, and only you accept what they hand in.

## A card's life

A card is taken into Doing, handed in with a note of what was done, and accepted by the person into Done. You can also drag cards, comment, edit, or send a card back to the top of Todo with what is wrong.

Each worker (the main agent, or a subagent) has at most one card in Doing, a limit you can raise, and acts only on its own cards. A card handed in goes to Review as it is.

## Running a card in a chat

A card waiting in Backlog or Todo can be run in a chat: ▶ on a Todo card or on the open card, or **Run in a Chat** in its menu. The card goes to Doing, and a new chat opens beside the board: its first message gives the card to the chat's agent as worker `chat-c3`, and the agent works the card through [the window tool](window-tool.md#the-board), as any worker does. The chat starts on the agent a new chat would.

## A card in a chat

Any chat of the project can take a card as context. Type `@`, go into **Board**, and pick the card: its chip goes with the message, and the agent reads the card as it is when the message goes (its column, note and what happened to it). The card open on the board is offered by itself, as the open file is, when no file is in sight: send it, or × to leave it out. A click on a card's chip brings the board back.

## Where it is kept

The board is kept in the app's database (`~/.local/share/localix-code/localix-code.sqlite`), so it outlives the app and every session reads the same one. After each change it is written out to `.localix/board.json` in the project, for git and for an agent in a terminal to read.

## From an agent

An agent plans on the same board with [the window tool](window-tool.md#the-board): it adds cards, takes one into Doing, hands it in to Review or blocks it with what it needs. The rules above hold for it as for any worker.

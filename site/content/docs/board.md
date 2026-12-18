# The board

The project's kanban: Backlog, Todo, Doing, Review, Done and Discarded. You hand cards to agents, and only you accept what they hand in.

> [!TABS] Walkthrough
> #### Track work
> Follow a task from the board into the chat where the agent worked on it.
>
> [![Project tasks grouped by status beside a chat](../../public/shots/board.webp)](../../public/shots/board.webp)
> #### Check the diff
> Inspect the changed lines before moving the card to Done.
>
> [![The discount calculation highlighted in the cart diff](../../public/shots/git.webp)](../../public/shots/git.webp)

## A card's life

A card is taken into Doing, handed in to Review with a note of what was done, and accepted by you into Done. You can also drag cards, comment, edit, or Send Back a card in Review with what is wrong.

Each worker (the main agent, or a subagent) holds at most one card in Doing, a limit you can raise, and changes only its own cards. Only a person moves a card into Done.

## Running a card in a chat

A card waiting in Todo has Run in Chat as its quick action. The card goes to Doing, and a new chat of the project starts on the agent a new chat would, with the card as its first message. The card then names that chat, so every device sees which chat works it, and its quick action becomes Open Chat.

## A card in a chat

Any chat of the project can take a card as context. Type `@`, go into Board, and pick the card: its chip goes with the message, and the agent reads the card as it is when the message goes (its column, note and what happened to it). The card open on the board is offered by itself, as the open file is: send it, or × to leave it out. A click on a card's chip brings the board back.

## Where it is kept

The board is kept by localixd on the machine, so it outlives the app, and every window and device that opens the project reads the same one.

## Agents and the board

The window tool does not give the app's agents the board in this release: a card reaches an agent as its chat's first message or as a chip. The rules above are localixd's, so they hold for any worker that changes a card.

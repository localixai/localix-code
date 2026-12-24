# Web pages in a work session

On the Mac, a web page can be a tab of a work session, beside the chat and the files. The page you look at can go to the agent as context, and you can comment on one element of it.

## Where a link opens

A link in a chat's answer, in a file or on a page chip asks where to open, every time. A small menu at the link shows the address with Copy at its end, then two choices:

- Open in Localix Code shows the page as a tab of the work session in front.
- Open in Browser opens it in your default browser.

Only the Mac app shows pages inside the window today. In a browser a link opens a new browser tab, and in the other places it opens in the system's browser. A mail link offers Open.

## A page tab

A page tab has Back, Forward, Reload (Stop while it loads), its address, Page Size, Find, Comment on an Element and Open in Browser. It is named by the page's title, and the address it moves to is kept, so it opens there again.

Each page is a WebKit view apart from the app. It cannot reach the app, keeps its cookies and storage apart from Safari's and the app's own, and opens only web addresses. A link that asks for a new window opens as another page tab, and downloads are refused. Anything drawn over a page, such as a menu or a dialog, hides it while it is up.

## Page context

The page tab in front is offered as the message's context, the way the file in front is: a chip with its title and address, which you can remove before sending. Any other page open in the window is attached from `@` › Pages, as the same chip. The agent gets a short reference to the page: its title, its address, whether it is still open, and the text you selected on it. The rest of the page's text is not sent with the message.

## Comment on an element

Comment on an Element turns on a mode that stays until Done. Click an element and write what should change; then click the next one. Each comment is a chip in the composer, named by your note, and a number on its element in the page, which stays there until the message is sent, a reload included. Click an element that has a number to change its comment or delete it. Take a chip out of the message and its number goes too. On a phone it is all at the foot of the page, and Open Chat takes you to the message. Your own words in the message stay as you wrote them.

With the chip, the agent gets the element as the page showed it when you picked it: its role, its name, a selector, its text and its markup, with tokens, event handlers and query strings stripped. It can find the element after the page has moved on.

## Chrome for agents

Settings › General has two switches for the app's agents. Agent access lets the agent in a chat work the window. Chrome for agents, shown only while Agent access is on and off by default, lets the agent also work pages in your Chrome, in tabs of its own, through [Localix Code for Chrome](chrome.md). Turning it off refuses the agent's next call to Chrome and leaves its tabs open.

On the Mac the agent in a chat opens and works its own page tabs through the window tool ([What agents can do](window-tool.md#web-pages)). With Agent access off it reaches no page, and a page chip in a message names the page's tools only while access is on.

# Web pages

Localix Code has no browser of its own: web pages open in your Chrome, where your sign-ins, extensions and tabs already are.

## Links you follow

An address you ⌘-click in a terminal, or a link in a chat's answer, opens in Google Chrome when it is installed, else in your default browser. A file of the project that no tab of the window takes opens in the app the system gives it.

## Pages an agent opens

An agent's pages load in your Chrome through [Localix Code for Chrome](chrome.md). Each page it opens is a tab of its own there (`w1`, `w2`…), gathered in a tab group named Localix in the window you used last, so you see every page it loads and can take over at any moment. It reads a page as an outline, fills in forms, clicks, waits for what it expects and takes screenshots there, with the same [window tool](window-tool.md) and words it uses for terminals and files. Its tabs stay in Chrome when the chat ends; close them as you would any tab.

A file of the project asked for as a page (a built site, a report) is served by the app on loopback, under an unguessable prefix, for Chrome to load: no dot-files and nothing outside the project.

## When Chrome is not there

If Chrome is closed or the extension is not installed, the agent is told so, with where to get it, and asked to tell you. The window says it once a run in its offer bar: "Agents use Chrome for web pages.", with **Install Localix Code for Chrome**. Nothing else in the window changes, and the agent goes on with what does not need a page.

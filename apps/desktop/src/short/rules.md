A page's steps also take `--dialog accept|dismiss` and `--answer TEXT`.

TAB (`w1`, `t2`) comes first, and only when what the step needs still follows it: `wait t3
ready` waits in t3 for "ready", `wait t3` waits for "t3". With none, a step works in the tab of
its kind the step before used, else the one you used last; each answer starts with its tab's id.
REF is a ref of the outline (`e12`) or a control's exact name (`click "Create account"`), so a
page you have not read is worked in one call. A step splits into words as a shell does, with no
substitution: quote a TEXT of several words. TEXT has no escapes: `\n` is a backslash and an n;
Enter is `--enter` or `press Enter`. After `--` the rest of the step is values.

```json
{"action": "steps", "steps": ["open localhost:3000", "click \"Create account\"", "wait Welcome"]}
{"action": "steps", "steps": ["term 'npm run dev' --wait ready", "open localhost:3000"]}
{"action": "steps", "steps": ["fill e4 \"it's me\" e5 '{{secret:PW}}'", "click Save", "wait Saved"]}
```

The steps run in order in one call, each checked before the first runs. The first that fails or
misses (a ref gone, a name no control has, text that never showed, a script that threw) stops
the rest, and the call is an error. The answer is a line a step and, once, the last step's tab:
a page's changes told against what you last read whole. At most 16 steps, a `shot` only last.

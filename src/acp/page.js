// The chat in the window: an ACP v1 client. The tab tells the page what localixd said (A and a
// name: begun, recv, closed, failed); the page posts each message it sends as one JSON line
// ("k" and it), which the tab hands to localixd as it is. The agent's Markdown is drawn by
// flowdown into elements; nothing an agent says is ever set as markup.
const $ = (id) => document.getElementById(id);
const G = {
  plus: "M8 3.5v9M3.5 8h9",
  up2: "M4.5 9.5L8 6l3.5 3.5",
  chart: "M4 12.5v-3M8 12.5v-8M12 12.5v-5.5",
  clock: "M8 2.5a5.5 5.5 0 1 1 0 11 5.5 5.5 0 0 1 0-11zM8 5v3l2 1.5",
  up: "M8 12.5v-9M4 7.5l4-4 4 4",
  stop: "M4 4h8v8H4z",
  chev: "M6 4l4 4-4 4",
  down: "M4.5 6.5L8 10l3.5-3.5",
  check: "M3.5 8.5l3 3 6-7",
  cross: "M4.5 4.5l7 7M11.5 4.5l-7 7",
  read: "M4 2.5h5l3 3v8H4zM9 2.5v3h3",
  edit: "M10.5 3l2.5 2.5-7 7H3.5V10z",
  run: "M3 4.5l3.5 3.5L3 11.5M8 12h5",
  find: "M7 3a4 4 0 1 1 0 8 4 4 0 0 1 0-8zM10 10l3.5 3.5",
  web: "M8 2.5a5.5 5.5 0 1 1 0 11 5.5 5.5 0 0 1 0-11zM2.5 8h11M8 2.5c-2 2.5-2 8.5 0 11M8 2.5c2 2.5 2 8.5 0 11",
  tool: "M10 3a3 3 0 0 0-2.8 4L3 11.2 4.8 13 9 8.8A3 3 0 0 0 13 6l-1.8 1.8-1.8-.4-.4-1.8z",
  arrow: "M6 4l4 4-4 4",
};
const KIND = { read: ["Read", G.read], edit: ["Edit", G.edit], delete: ["Delete", G.cross], move: ["Move", G.edit],
  search: ["Search", G.find], execute: ["Run", G.run], fetch: ["Fetch", G.web], think: ["Think", G.tool] };
const glyph = (d) => svgPath(d);

// ---- JSON-RPC over the tab's link ---------------------------------------------------------
let nextId = 1;
const pending = new Map();
const send = (message) => act(Object.assign({ jsonrpc: "2.0" }, message));
function call(method, params) {
  const id = nextId++;
  send({ id, method, params });
  return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
}

const S = { commands: [], known: new Set(), folder: "", session: null, busy: false, linked: false, last: null, tools: new Map(),
  plan: null, asks: [], sessions: [], started: 0, timer: 0 };

// ---- The bar and the composer's state -------------------------------------------------------
// The composer's status strip (`null` folds it): what keeps the chat from working, and what to do.
const WARN = "M8 2.8 14 13.2H2zM8 6.6v3M8 11.4v.1";
const PLUG = "M6 2.5v3M10 2.5v3M4.5 5.5h7v2.5a3.5 3.5 0 0 1-7 0zM8 11.5v2";
const RETRY = "M13 8a5 5 0 1 1-1.5-3.6M13 2.5v3h-3";
function status(said) {
  const strip = $("status");
  if (!said) {
    strip.removeAttribute("data-on");
    return;
  }
  const words = el("span.words", {}, el("b", { text: said.words }),
    said.code ? document.createTextNode(" ") : null, said.code ? el("code", { text: said.code }) : null,
    said.detail ? el("span", { text: " " + said.detail }) : null);
  const acts = said.acts.map(([label, glyphPath, run]) => {
    const b = el("button.act", { type: "button" }, glyphPath ? svgPath(glyphPath) : null, document.createTextNode(label));
    b.addEventListener("click", run);
    return b;
  });
  const g = svgPath(said.icon);
  g.classList.add(said.tone);
  strip.firstChild.replaceChildren(el("div.row", { role: said.tone === "bad" ? "alert" : "status" }, g, words, el("span.acts", {}, acts)));
  strip.setAttribute("data-on", "");
}
// The chat's name: over the conversation, and the tab's own title in the strip and the side.
function named(text) {
  $("title").textContent = text;
  document.title = "desk · " + text;
}
const relink = () => { status({ icon: PLUG, tone: "calm", words: "Connecting to localixd…", acts: [] }); act("relink"); };
// A short line whose words rise out of a blur one after another, 65ms apart, the cascade
// stopping after eight words; a screen reader reads the sentence once.
function blurWords(text) {
  const words = text.split(" ");
  const line = el("span", { "aria-label": text });
  words.forEach((word, i) => {
    line.append(el("span.blur-word", { "aria-hidden": "true", text: word, style: "animation-delay:" + Math.min(i, 8) * 65 + "ms" }));
    if (i < words.length - 1) line.append(document.createTextNode(" "));
  });
  return line;
}
function canWrite() {
  const input = $("input");
  const stop = S.busy;
  input.disabled = !S.linked;
  input.placeholder = S.session && !S.unsent ? "Reply…" : "Ask anything";
  const button = $("send");
  button.toggleAttribute("data-stop", stop);
  button.replaceChildren(stop ? svgPath("M7 5h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z", 24) : svgPath("m5 12 7-7 7 7M12 19V5", 24));
  button.title = stop ? "Stop" : "Send";
  button.setAttribute("aria-label", button.title);
  button.disabled = !S.linked || (!stop && !input.value.trim());
  $("new").disabled = !S.linked || S.busy;
  $("history").disabled = !S.linked || S.busy;
}
function setBusy(busy) {
  S.busy = busy;
  clearInterval(S.timer);
  const old = $("working");
  if (old) old.remove();
  if (busy) {
    S.started = Date.now();
    const words = el("span", { text: "Working" });
    const line = el("div.working", {}, el("span.spin"), words);
    line.id = "working";
    log(line, true);
    S.timer = setInterval(() => {
      const s = Math.round((Date.now() - S.started) / 1000);
      words.textContent = s < 3 ? "Working" : "Working · " + clock(s);
    }, 1000);
  }
  canWrite();
}
const clock = (s) => (s < 60 ? s + "s" : Math.floor(s / 60) + "m " + (s % 60) + "s");

// ---- The conversation ---------------------------------------------------------------------
const box = () => $("scroll");
const atEnd = (by) => box().scrollHeight - box().scrollTop - box().clientHeight < by;
const toEnd = () => { box().scrollTop = box().scrollHeight; };
// `node` added to the conversation before the working line; the view follows when it was at the end.
function log(node, last) {
  const greet = $("log").querySelector(".greet");
  if (greet) greet.remove();
  const stick = atEnd(160);
  const working = $("working");
  if (working && !last) $("log").insertBefore(node, working);
  else $("log").append(node);
  if (stick) toEnd();
  return node;
}
function greeting() {
  const hour = new Date().getHours();
  const part = hour >= 5 && hour < 12 ? "morning" : hour >= 12 && hour < 17 ? "afternoon" : hour >= 17 && hour < 22 ? "evening" : "night";
  return el("div.greet", {}, el("h1", {}, blurWords("Good " + part)), el("p", { text: "How can I help you today?" }));
}
function clear() {
  for (const block of document.querySelectorAll(".say")) if (block.view) block.view.destroy();
  $("log").replaceChildren(greeting());
  $("asks").replaceChildren();
  S.context = null; S.totals = null;
  usage(null);
  S.last = null; S.tools.clear(); S.plan = null; S.asks = []; S.known.clear();
}
// Where a turn ended otherwise than done: a short label, the agent's own words under it on a
// click, and Retry for the latest, which sends the person's words again.
function ended(label, detail, again) {
  settle();
  for (const old of document.querySelectorAll(".end .act")) old.remove();
  const line = el("div.line", {}, svgPath(WARN));
  const end = el("div.end", { role: "note" }, line);
  if (detail) {
    const more = el("pre", { text: detail, hidden: "" });
    const open = el("button.label", { type: "button", text: label, title: detail, "aria-expanded": "false" });
    open.addEventListener("click", () => {
      more.hidden = !more.hidden;
      open.setAttribute("aria-expanded", String(!more.hidden));
    });
    line.append(open);
    end.append(more);
  } else line.append(el("span.label", { text: label }));
  if (again) {
    const retry = el("button.act", { type: "button" }, svgPath(RETRY), document.createTextNode("Retry"));
    retry.addEventListener("click", () => { retry.remove(); prompt(again); });
    line.append(retry);
  }
  log(end);
}
function textOf(c) {
  if (!c) return "";
  if (Array.isArray(c)) return c.map(textOf).join("");
  if (c.type === "text") return c.text || "";
  if (c.type === "content") return textOf(c.content);
  if (c.type === "resource_link") return "[" + (c.name || c.uri) + "]";
  if (c.type === "resource") return (c.resource && c.resource.text) || "";
  if (c.type === "image") return "[image]";
  return "";
}

// What streams in: the person's words, the agent's, its thinking. A kind that goes on is one
// element, its text growing.
function stream(kind, content) {
  const text = textOf(content);
  if (!text) return;
  if (!S.last || S.last.kind !== kind) {
    if (S.last) finish(S.last);
    S.last = { kind, node: log(block(kind)), text: "" };
  }
  S.last.text += text;
  draw(S.last, true);
  if (atEnd(200)) toEnd();
}
function block(kind) {
  if (kind === "you") return el("div.you");
  if (kind === "say") {
    const node = el("div.say");
    node.view = Flowdown.mount(node, { highlight: Flowdown.highlight, caret: true });
    return node;
  }
  return fold("think", [glyph(G.chev), el("span", { text: "Thinking" })], el("div.body"));
}
function draw(b, live) {
  if (b.kind === "you") b.node.textContent = b.text;
  else if (b.kind === "say") b.node.view.update(b.text, { streaming: live });
  else {
    b.node.querySelector(".body").textContent = b.text.trim();
    b.node.querySelector("button span").textContent = live && S.busy ? "Thinking" : "Thought";
  }
}
function finish(b) { draw(b, false); }
function settle() { if (S.last) finish(S.last); S.last = null; }
function fold(kind, face, body) {
  const node = el("div.fold." + kind);
  const button = el("button", { type: "button", "aria-expanded": "false" }, face);
  button.addEventListener("click", () => {
    const open = !node.hasAttribute("data-open");
    node.toggleAttribute("data-open", open);
    button.setAttribute("aria-expanded", String(open));
  });
  node.append(button, body);
  return node;
}
// A link in an answer opens as a page of the window beside the chat, never in place of it.
document.addEventListener("click", (e) => {
  const a = e.target.closest && e.target.closest("a[href]");
  if (!a) return;
  e.preventDefault();
  if (/^https?:\/\//.test(a.href)) post("o " + a.href);
});

// ---- Tools and the plan ---------------------------------------------------------------------
function tool(u) {
  let t = S.tools.get(u.toolCallId);
  if (!t) {
    settle();
    t = { kind: "", title: "", status: "pending", at: Date.now(), took: 0 };
    t.node = log(fold("tool", [], el("div.body")));
    S.tools.set(u.toolCallId, t);
  }
  if (u.kind) t.kind = u.kind;
  if (u.title) t.title = u.title;
  if (u.status) t.status = u.status;
  if ((t.status === "completed" || t.status === "failed") && !t.took) t.took = Date.now() - t.at;
  const input = u.rawInput || t.input || {};
  t.input = input;
  const path = (u.locations && u.locations[0] && u.locations[0].path) || input.file_path || input.path || "";
  const about = input.command || path || input.pattern || input.url || input.query || "";
  const [word, icon] = KIND[t.kind] || [t.title || "Tool", G.tool];
  // The title says what the call was; when the agent's title is the command itself, the kind's word leads.
  const what = t.title && t.title !== about && t.title.length < 48 ? t.title : word;
  const working = t.status === "pending" || t.status === "in_progress";
  const failed = t.status === "failed";
  const mark = working ? el("span.mark", {}, el("span.spin")) : el("span.mark" + (failed ? ".bad" : ""), {}, glyph(failed ? G.cross : icon));
  const time = t.took > 1000 ? el("span.time", { text: (t.took / 1000).toFixed(1) + "s" }) : null;
  t.node.firstChild.replaceChildren(mark, el("span.what", { text: what }),
    about && about !== what ? el("span.about", { text: about.split("\n")[0], title: about }) : null, time);
  t.node.toggleAttribute("data-failed", failed);
  const body = t.node.querySelector(".body");
  if (u.content && u.content.length) body.replaceChildren(...u.content.map(toolContent));
  else if (!body.childNodes.length && (about || u.rawInput)) body.textContent = about || JSON.stringify(input, null, 2);
  if (failed && !t.opened) { t.opened = true; t.node.firstChild.click(); }
}
function toolContent(c) {
  if (c.type !== "diff") return document.createTextNode(textOf(c) + "\n");
  const out = [el("div.path", { text: c.path })];
  const old = (c.oldText || "").split("\n");
  const now = (c.newText || "").split("\n");
  let a = 0;
  while (a < old.length && a < now.length && old[a] === now[a]) a++;
  let b = 0;
  while (b < old.length - a && b < now.length - a && old[old.length - 1 - b] === now[now.length - 1 - b]) b++;
  for (const l of old.slice(a, old.length - b)) out.push(el("div.del", { text: "− " + l }));
  for (const l of now.slice(a, now.length - b)) out.push(el("div.add", { text: "+ " + l }));
  return el("div", {}, out);
}
function plan(entries) {
  if (!S.plan || !S.plan.isConnected) { settle(); S.plan = log(el("div.plan")); }
  const done = (entries || []).filter((e) => e.status === "completed").length;
  S.plan.replaceChildren(el("b", { text: "Plan · " + done + " of " + (entries || []).length }), el("ol", {}, (entries || []).map((e) =>
    el("li", { "data-s": e.status }, el("span.mark", {}, e.status === "completed" ? glyph(G.check)
      : e.status === "in_progress" ? el("span.spin") : el("span.ring")), el("span", { text: e.content })))));
}
// How much of the context the session has used: a ring and the share; pointed at, a card with
// the context and the session's totals (each turn's tokens added up, the cost localixd said).
function usage(u) {
  const box = $("usage");
  if (u) S.context = u;
  u = S.context;
  if (!u || !u.size) { box.hidden = !S.totals; if (S.totals) box.replaceChildren(glyph(G.chart)); return; }
  box.hidden = false;
  const share = Math.min(1, (u.used || 0) / u.size);
  const ring = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  ring.setAttribute("viewBox", "0 0 16 16");
  const circle = (colour, dash) => {
    const c = document.createElementNS("http://www.w3.org/2000/svg", "circle");
    c.setAttribute("cx", "8"); c.setAttribute("cy", "8"); c.setAttribute("r", "6");
    c.setAttribute("stroke", colour);
    if (dash !== undefined) c.setAttribute("stroke-dasharray", dash * 37.7 + " 37.7");
    return c;
  };
  ring.append(circle("var(--ov-3)"), circle(share > 0.9 ? "var(--bad)" : share > 0.75 ? "#e8590c" : "var(--ink-2)", share));
  box.replaceChildren(ring, el("span", { text: Math.round(share * 100) + "%" }));
}
// A turn's tokens, as the prompt's answer gives them, added to the session's.
function counted(t) {
  if (!t) return;
  const sum = S.totals || {};
  for (const k of ["totalTokens", "inputTokens", "cachedReadTokens", "cachedWriteTokens", "outputTokens", "thoughtTokens"]) {
    if (typeof t[k] === "number") sum[k] = (sum[k] || 0) + t[k];
  }
  S.totals = sum;
  usage(null);
}
const NUM = new Intl.NumberFormat("en-US");
// Tokens as a person reads them: 52.6K, 1M.
const k = (n) => new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(n);
function usageCard() {
  const node = el("div.panel.card", { role: "dialog", "aria-label": "Usage" });
  const u = S.context, t = S.totals || {};
  const line = (label, value) => el("div.kv", {}, el("dt", { text: label }), el("dd", { text: value }));
  if (u && u.size) {
    const share = Math.min(1, (u.used || 0) / u.size);
    node.append(el("p.head", { text: "Context " + Math.round(share * 100) + "% full" }),
      el("div.meter", {}, el("i", { style: "width:" + (share * 100).toFixed(1) + "%" })),
      el("p.detail", { text: k(u.used || 0) + " of " + k(u.size) + " tokens" }));
  }
  const rows = [["Total tokens", t.totalTokens], ["Input", t.inputTokens], ["Cached input", t.cachedReadTokens],
    ["Cache write", t.cachedWriteTokens], ["Output", t.outputTokens], ["Reasoning", t.thoughtTokens]]
    .filter(([, v]) => typeof v === "number").map(([k, v]) => line(k, NUM.format(v)));
  if (u && u.cost && typeof u.cost.amount === "number") {
    rows.push(line("Cost", new Intl.NumberFormat("en-US", { style: "currency", currency: u.cost.currency || "USD", maximumFractionDigits: 4 }).format(u.cost.amount)));
  }
  if (u && u.size) node.append(el("div.sep"));
  node.append(el("p.head", { text: "Session Total" }), rows.length ? el("dl", {}, rows) : el("p.none", { text: "No recorded usage yet." }));
  return node;
}
// The card opens as the pointer rests on the ring, or by a press or the keyboard; it shuts as the
// pointer leaves both.
(() => {
  const box = $("usage");
  let wait = 0;
  const open = () => { if (!PANEL || PANEL.anchor !== box) openPanel(box, usageCard()); };
  const later = (fn, ms) => { clearTimeout(wait); wait = setTimeout(fn, ms); };
  const away = () => later(() => { if (PANEL && PANEL.anchor === box && !PANEL.node.matches(":hover") && !box.matches(":hover")) closePanel(); }, 100);
  box.addEventListener("mouseenter", () => later(open, 200));
  box.addEventListener("mouseleave", away);
  box.addEventListener("click", () => (PANEL && PANEL.anchor === box ? closePanel() : open()));
  document.addEventListener("mouseover", (e) => { if (PANEL && PANEL.anchor === box && PANEL.node.contains(e.target)) clearTimeout(wait); });
  document.addEventListener("mouseout", (e) => { if (PANEL && PANEL.anchor === box && PANEL.node.contains(e.target)) away(); });
})();

// ---- What the agent asks: one card over the composer, answered there ------------------------
function asked(id, method, p) {
  if (method !== "session/request_permission") {
    return send({ id, error: { code: -32601, message: "the chat does not offer " + method } });
  }
  if (p.toolCall) tool(p.toolCall);
  const what = (p.toolCall && p.toolCall.title) || "go on";
  const input = (p.toolCall && p.toolCall.rawInput) || {};
  const detail = input.command || input.file_path || input.path || input.url;
  const card = el("div.ask", { role: "group", "aria-label": "The agent asks to " + what },
    el("small", { text: "The agent asks to" }), el("p", { text: what }), detail ? el("pre", { text: String(detail) }) : null);
  const done = (outcome) => {
    send({ id, result: { outcome } });
    card.remove();
    S.asks = S.asks.filter((a) => a !== card);
  };
  const order = ["reject_once", "reject_always", "allow_always", "allow_once"];
  const options = (p.options || []).slice().sort((x, y) => order.indexOf(x.kind) - order.indexOf(y.kind));
  card.append(el("div.do", {}, options.map((o) => el("button.btn" + (o.kind === "allow_once" ? ".go" : ""),
    { type: "button", text: o.name, onclick: () => done({ outcome: "selected", optionId: o.optionId }) }))));
  card.cancel = () => done({ outcome: "cancelled" });
  S.asks.push(card);
  $("asks").append(card);
}

// ---- The session's settings: pills over the composer, each opening its panel ---------------
// Where an option goes is its ACP category, never its name: the model (whose values are grouped
// by harness, so picking another harness's model moves a new session there) with its thinking
// level and the model's own settings in one pill; the mode in its own, loud when the daemon says
// a mode acts without asking; every other option behind the settings pill.
const shield = "M8 2l5 2v4c0 3-2.2 5.2-5 6-2.8-.8-5-3-5-6V4z";
const shieldOff = "M3 3l10 10M5 3.2L8 2l5 2v4c0 1-.3 2-.8 2.9M10.9 12.4c-.8.7-1.8 1.3-2.9 1.6-2.8-.8-5-3-5-6V5.3";
const sliders = "M3 5h6M12 5h1M3 11h1M7 11h6M9.5 3.5v3M5.5 9.5v3";
const searchGlyph = "M7 3a4 4 0 1 1 0 8 4 4 0 0 1 0-8zM10 10l3.5 3.5";
const HARNESS = new Map();
// Each agent's state as localixd says it ("ready", "missing"...): a dot in the picker.
const READY = new Map();
const isSelect = (o) => Array.isArray(o.options) && typeof o.currentValue === "string";
function groupsOf(o) {
  const grouped = o.options.filter((x) => Array.isArray(x.options));
  if (!grouped.length) return [{ id: "", name: "", values: o.options }];
  return grouped.map((g) => ({ id: g.group || g.groupId || "", name: g.name || "", values: g.options }));
}
function currentOf(o) {
  for (const g of groupsOf(o)) {
    const value = g.values.find((x) => x.value === o.currentValue);
    if (value) return { value, group: g.id };
  }
  return null;
}
const loose = (value) => !!(value && value._meta && value._meta["ai.localix/approvals"] === false);
const PLACES = { model: "model", thought_level: "effort", model_config: "tune", mode: "mode" };
function placed(list) {
  const out = { model: null, effort: null, mode: null, tune: [], more: [] };
  for (const o of list || []) {
    if (!isSelect(o)) continue;
    const place = PLACES[o.category] || "more";
    if ((place === "model" || place === "effort" || place === "mode") && !out[place]) out[place] = o;
    else (place === "more" || place === "mode" ? out.more : out.tune).push(o);
  }
  return out;
}
// A harness's mark: the daemon's SVG, read as an image's markup and kept to its drawing alone.
function harnessMark(id) {
  const holder = el("span.harness");
  const svg = HARNESS.get(id);
  if (!svg) { holder.append(glyph(G.tool)); return holder; }
  const doc = new DOMParser().parseFromString(svg, "image/svg+xml");
  const root = doc.documentElement;
  if (root.nodeName !== "svg") { holder.append(glyph(G.tool)); return holder; }
  for (const bad of root.querySelectorAll("script,foreignObject,a,use,image,style")) bad.remove();
  for (const node of [root, ...root.querySelectorAll("*")]) {
    for (const attr of [...node.attributes]) if (/^on|href$/i.test(attr.name)) node.removeAttribute(attr.name);
  }
  root.removeAttribute("width"); root.removeAttribute("height");
  holder.append(document.importNode(root, true));
  return holder;
}
let OPTS = placed([]);
function options(list) {
  S.options = list || [];
  OPTS = placed(S.options);
  closePanel();
  // The model: a button inside the composer, at the start of its row, opening the model picker.
  const slot = $("model");
  if (OPTS.model) {
    const now = currentOf(OPTS.model);
    const name = now ? now.value.name : OPTS.model.currentValue;
    const harness = now && groupsOf(OPTS.model).find((g) => g.id === now.group);
    const label = "Model: " + [harness && harness.name, name].filter(Boolean).join(" · ");
    const button = el("button.chip.model", { type: "button", title: label, "aria-label": label, "aria-haspopup": "dialog", "aria-expanded": "false" },
      harnessMark(now ? now.group : ""), el("span.name", { text: name }),
      glyph(G.up2));
    button.lastChild.classList.add("chev");
    button.addEventListener("click", () => { if (PANEL?.anchor === button) closePanel(); else openPanel(button, modelPanel()); });
    slot.replaceChildren(button);
    if (OPTS.effort) {
      const effort = OPTS.effort;
      const value = currentOf(effort)?.value.name || effort.currentValue;
      slot.append(chip("effort", (effort.name || "Reasoning") + ": " + value,
        [el("span.label", { text: value })], (anchor) =>
          menuAbove(anchor, groupsOf(effort).flatMap((g) => g.values.map((v) => valueItem(effort, v))))));
    }
  } else slot.replaceChildren();
  // The session's other settings: a row over the composer.
  const chips = [];
  if (OPTS.mode) {
    const now = currentOf(OPTS.mode);
    const off = now && loose(now.value);
    chips.push(chip("mode" + (off ? ".loose" : ""), OPTS.mode.name + ": " + (now ? now.value.name : ""),
      [glyph(off ? shieldOff : shield), el("span.label", { text: now ? now.value.name : OPTS.mode.currentValue })], modeMenu));
  }
  if (OPTS.more.length) chips.push(chip("icon", "Session Options", [glyph(sliders)], moreMenu, true));
  $("pills").replaceChildren(...chips);
  rowEdges($("pills"));
}
function chip(kind, label, face, menu, bare) {
  const button = el("button.chip." + kind, { type: "button", title: label, "aria-label": label, "aria-haspopup": "menu" },
    face, bare ? null : glyph(G.down));
  if (!bare) button.lastChild.classList.add("chev");
  button.addEventListener("click", (e) => { e.stopPropagation(); closePanel(); menu(button); });
  return button;
}
let PANEL = null;
function openPanel(anchor, node) {
  closePanel();
  // Under a button of the bar, right edges together; over a pill, left edges together.
  const at = anchor.getBoundingClientRect();
  if (anchor.id === "usage") {
    // Right over the ring, right edges together, opening from that corner.
    node.style.right = Math.max(8, innerWidth - at.right) + "px";
    node.style.bottom = innerHeight - at.top + 6 + "px";
    node.style.transformOrigin = "bottom right";
  } else if (anchor.closest(".bar")) {
    node.style.top = at.bottom + 6 + "px";
    node.style.transformOrigin = "top right";
    node.style.right = Math.max(8, innerWidth - at.right) + "px";
    node.style.maxHeight = Math.min(480, innerHeight - at.bottom - 24) + "px";
  } else {
    // Over the composer, as its menus open, at the pill's left.
    const card = (node.classList.contains("model-picker") ? anchor : $("pills")).getBoundingClientRect();
    node.style.left = Math.max(8, Math.min(at.left - 4, innerWidth - (node.classList.contains("model-picker") ? 368 : 328))) + "px";
    node.style.transformOrigin = "bottom left";
    node.style.bottom = innerHeight - card.top + 6 + "px";
    node.style.maxHeight = Math.min(480, card.top - 24) + "px";
  }
  document.body.append(node);
  anchor.setAttribute("aria-expanded", "true");
  PANEL = { node, anchor };
  const first = node.querySelector('[role="tab"][aria-selected="true"]') || node.querySelector("input") || node.querySelector(".row[aria-checked=true]") || node.querySelector(".row");
  if (first) first.focus();
  const chosen = node.querySelector(".row[aria-checked=true], .row[aria-pressed=true]");
  if (chosen) chosen.scrollIntoView({ block: "nearest" });
}
function closePanel() {
  if (!PANEL) return;
  PANEL.node.remove();
  PANEL.anchor.setAttribute("aria-expanded", "false");
  PANEL = null;
}
document.addEventListener("mousedown", (e) => { if (PANEL && !PANEL.node.contains(e.target) && !PANEL.anchor.contains(e.target)) closePanel(); });
document.addEventListener("keydown", (e) => {
  if (!PANEL) return;
  if (e.key === "Escape") { e.preventDefault(); const back = PANEL.anchor; closePanel(); back.focus(); return; }
  if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
  e.preventDefault();
  const rows = [...PANEL.node.querySelectorAll(".row:not([hidden])")];
  const at = rows.indexOf(document.activeElement);
  const next = rows[Math.max(0, Math.min(rows.length - 1, at + (e.key === "ArrowDown" ? 1 : -1)))];
  if (next) { next.focus(); next.scrollIntoView({ block: "nearest" }); }
});
// ---- The session's settings, in the window's own menus --------------------------------------
// Each opens as the system's pop-up button does: over its button, the chosen item on the
// button's place, every value with its description as a second line.
// A description is one line under its item: a long one is cut at a word, with an ellipsis.
const line = (text) => (!text || text.length <= 64 ? text : text.slice(0, 64).replace(/\s+\S*$/, "") + "\u2026");
const valueItem = (o, v, group) => ({
  label: v.name || v.value,
  detail: v.description && v.description !== (v.name || v.value) ? line(v.description) : undefined,
  marked: v.value === o.currentValue && (!group || !currentOf(o) || currentOf(o).group === group),
  run: () => { if (v.value !== o.currentValue) choose(o.id, v.value); },
});
// A setting as a submenu, its value in its title: "Effort: Medium".
function settingMenu(o) {
  const now = currentOf(o);
  return { label: (o.name || o.id) + (now ? ": " + now.value.name : ""),
    items: groupsOf(o).flatMap((g) => g.values.map((v) => valueItem(o, v))) };
}
// All agents stay in reach while only the selected agent's models scroll.
function modelPanel() {
  const o = OPTS.model;
  const groups = groupsOf(o);
  const now = currentOf(o);
  const tabs = el("div.agents", { role: "tablist", "aria-label": "Agents" });
  const list = el("div.list", { id: "model-values", role: "tabpanel" });
  const panel = el("div.panel.model-picker", { role: "dialog", "aria-label": "Choose a Model" }, tabs, list);
  const buttons = groups.map((g, i) => {
    const tab = el("button.agent", { type: "button", role: "tab", id: "model-agent-" + i, "aria-controls": list.id },
      harnessMark(g.id), el("span", { text: g.name || g.id || "Models" }));
    tab.addEventListener("click", () => show(i, true));
    return tab;
  });
  function show(i, focus) {
    const g = groups[i];
    buttons.forEach((tab, at) => {
      tab.setAttribute("aria-selected", String(at === i));
      tab.tabIndex = at === i ? 0 : -1;
    });
    list.setAttribute("aria-labelledby", buttons[i].id);
    list.replaceChildren(...g.values.map((v) => {
      const on = now?.group === g.id && now.value.value === v.value;
      const row = el("button.row", { type: "button", "aria-pressed": String(on), title: v.description || "" },
        el("span.text", {}, el("b", { text: v.name || v.value })), on ? glyph(G.check) : []);
      row.addEventListener("click", () => { const back = PANEL?.anchor; closePanel(); back?.focus(); if (!on) choose(o.id, v.value); });
      return row;
    }));
    if (!g.values.length) list.append(el("p.none", { text: "No models available" }));
    list.scrollTop = 0;
    if (focus) { buttons[i].focus(); rowInView(tabs, buttons[i]); rowEdges(tabs); }
  }
  tabs.append(...buttons);
  tabs.addEventListener("keydown", (e) => {
    const at = buttons.indexOf(e.target);
    if (at < 0 || !["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
    e.preventDefault();
    show(e.key === "Home" ? 0 : e.key === "End" ? buttons.length - 1 :
      (at + (e.key === "ArrowRight" ? 1 : -1) + buttons.length) % buttons.length, true);
  });
  show(Math.max(0, groups.findIndex((g) => g.id === now?.group)), false);
  across(tabs, '[aria-selected="true"]', 0);
  const tune = OPTS.tune;
  if (tune.length) {
    const settings = el("button.btn.plain", { type: "button", text: "Model Settings", "aria-haspopup": "menu" });
    settings.addEventListener("click", () => menuAbove(settings, tune.map(settingMenu)));
    panel.append(el("div.model-settings", {}, settings));
  }
  return panel;
}
function modeMenu(button) {
  const o = OPTS.mode;
  menuAbove(button, groupsOf(o).flatMap((g) => g.values.map((v) => valueItem(o, v))));
}
function moreMenu(button) {
  menuAbove(button, OPTS.more.map(settingMenu));
}
async function choose(configId, value) {
  try {
    const r = await call("session/set_config_option", { sessionId: S.session, configId, value });
    if (r && r.configOptions) options(r.configOptions);
  } catch (e) {
    status({ icon: WARN, tone: "warn", words: "The setting did not change.", detail: e.message, acts: [["Dismiss", "", () => status(null)]] });
  }
}

// ---- Sessions: the project's chats, in the bar's menu ----------------------------------------
const meta = (s, key) => s._meta && s._meta["ai.localix/" + key];
function when(at) {
  if (!at) return "";
  const d = new Date(at), now = new Date();
  if (now - d < 864e5 && d.getDate() === now.getDate()) return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  if (now - d < 6 * 864e5) return d.toLocaleDateString([], { weekday: "short" });
  return d.toLocaleDateString([], { month: "short", day: "numeric" });
}
async function list() {
  try {
    const r = await call("session/list", { cwd: S.folder });
    S.sessions = (r && r.sessions) || [];
  } catch (_) {
    S.sessions = [];
  }
  // The list open as more arrives is drawn again in place: its search and focus kept, never
  // under a press (a row replaced between the press and its release would take no click).
  if (PANEL && PANEL.anchor === $("history") && PANEL.node.refresh) PANEL.node.refresh();
}
function history() {
  // The rows of the tabs' list at the window's side: the agent's mark in a tile, the title over
  // the agent and when; the open chat raised as the tab shown is, a working one dotted.
  const node = el("div.panel.chats", { role: "dialog", "aria-label": "Chats" });
  const rowOf = (s) => {
    const live = (meta(s, "turn") || {}).state === "running";
    const h = meta(s, "harness") || {};
    const on = s.sessionId === S.session;
    const tile = el("span.ic", {}, harnessMark(h.id || ""), live ? el("span.d", { title: "Working", "aria-label": "Working" }) : null);
    const button = el("button.row.session" + (on ? ".on" : ""), { type: "button", role: "menuitemradio", "aria-checked": String(on), title: s.title || "Untitled", "data-id": s.sessionId },
      tile, el("span.tx", {}, el("span.n", { text: s.title || "Untitled" }), el("span.u", { text: [h.name, when(s.updatedAt)].filter(Boolean).join(" \u00b7 ") })));
    button.addEventListener("click", () => { closePanel(); open(s.sessionId, s.title); });
    return button;
  };
  const input = el("input", { type: "text", placeholder: "Search chats", "aria-label": "Search Chats", spellcheck: "false" });
  const list = el("div.list", { role: "menu" });
  let pressed = false, owed = false;
  const draw = () => {
    if (pressed) { owed = true; return; }
    const q = input.value.trim().toLowerCase();
    const all = S.sessions.filter((x) => !(S.unsent && x.sessionId === S.session)).slice(0, 60);
    const kept = all.filter((x) => !q || (x.title || "Untitled").toLowerCase().includes(q) || ((meta(x, "harness") || {}).name || "").toLowerCase().includes(q));
    const focused = document.activeElement && list.contains(document.activeElement) ? document.activeElement.dataset.id : null;
    list.replaceChildren(...(kept.length ? kept.map(rowOf) : [el("p.none", { text: all.length ? "No chat matches" : "No chats in this project yet" })]));
    if (focused) { const again = list.querySelector('[data-id="' + CSS.escape(focused) + '"]'); if (again) again.focus(); }
  };
  list.addEventListener("mousedown", () => { pressed = true; });
  document.addEventListener("mouseup", () => {
    if (!pressed) return;
    pressed = false;
    // After the click the release makes: then the rows may change.
    if (owed) { owed = false; setTimeout(() => { if (node.isConnected) draw(); }, 0); }
  });
  input.addEventListener("input", draw);
  input.addEventListener("keydown", (e) => { if (e.key === "Enter") { const first = list.querySelector(".row"); if (first) first.click(); } });
  node.append(el("label.search", {}, glyph(searchGlyph), input), list);
  node.refresh = draw;
  draw();
  return node;
}
// localixd's word on a session of any folder: this folder's are kept for the menu.
function changed(p) {
  const s = p.session;
  if (!s || s.cwd !== S.folder) return;
  const at = S.sessions.findIndex((x) => x.sessionId === s.sessionId);
  if (p.op === "deleted") { if (at >= 0) S.sessions.splice(at, 1); }
  else if (at >= 0) S.sessions[at] = s;
  else S.sessions.unshift(s);
  S.sessions.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
  if (s.sessionId === S.session && s.title) named(s.title);
}
async function fresh() {
  if (S.busy || !S.linked) return;
  clear();
  S.session = null;
  S.unsent = true;
  named("New Chat");
  options([]);
  canWrite();
  $("input").focus();
  try {
    await made();
  } catch (e) {
    status({ icon: WARN, tone: "bad", words: "No agent could start.", detail: e.message, acts: [["Retry", RETRY, () => { status(null); fresh(); }]] });
  }
  canWrite();
}
// A session is made as the first message goes: a new chat costs nothing until it is used.
async function made() {
  const r = await call("session/new", { cwd: S.folder, mcpServers: [] });
  S.session = r.sessionId;
  options(r.configOptions);
  return r.sessionId;
}
async function open(id, title) {
  if (S.busy || id === S.session) return;
  clear();
  S.session = id;
  S.unsent = false;
  named(title || "Chat");
  try {
    const r = await call("session/load", { sessionId: id, cwd: S.folder, mcpServers: [] });
    options(r && r.configOptions);
  } catch (e) {
    ended("This chat did not open", e.message);
  }
  settle();
  toEnd();
  canWrite();
  $("input").focus();
}
async function prompt(text) {
  if (S.busy || !S.linked || !text.trim()) return;
  settle();
  const turn = log(el("div.turn"));
  turn.append(el("div.you", { text }));
  setBusy(true);
  try {
    if (!S.session) await made();
    S.unsent = false;
    const r = await call("session/prompt", { sessionId: S.session, prompt: blocks(text) });
    settle();
    counted(r && r.usage);
    const why = r && r.stopReason;
    if (why === "cancelled") ended("Stopped");
    else if (why === "max_tokens" || why === "max_turn_requests") ended("The reply reached its limit", "", text);
    else if (why === "refusal") ended("The agent declined to answer", "", text);
  } catch (e) {
    ended("The reply did not finish", e.message, text);
  }
  setBusy(false);
  list();
}
// The message as ACP's blocks: its text, then each file it names with `@` that was picked from
// the menu, as a link the agent reads itself.
function blocks(text) {
  const out = [{ type: "text", text }];
  const seen = new Set();
  for (const m of text.matchAll(/(^|\s)@(\S+)/g)) {
    const path = m[2];
    if (!S.known.has(path) || seen.has(path)) continue;
    seen.add(path);
    const uri = "file://" + encodeURI(S.folder.replace(/\/$/, "") + "/" + path);
    out.push({ type: "resource_link", uri, name: path.split("/").pop() });
  }
  return out;
}
function stop() {
  if (!S.session || !S.busy) return;
  send({ method: "session/cancel", params: { sessionId: S.session } });
  S.asks.slice().forEach((card) => card.cancel());
}

// ---- What localixd sends ----------------------------------------------------------------------
function notified(method, p) {
  if (method === "_ai.localix/sessions/changed") return changed(p || {});
  // A harness's sessions read in the background: what it found is listed again.
  if (method === "_ai.localix/sessions/pending") return list();
  if (method !== "session/update" || !p || p.sessionId !== S.session) return;
  const u = p.update || {};
  switch (u.sessionUpdate) {
    // The person's own words come back as the turn begins: shown once, as they were sent.
    case "user_message_chunk": return S.busy ? undefined : stream("you", u.content);
    case "agent_message_chunk": return stream("say", u.content);
    case "agent_thought_chunk": return stream("think", u.content);
    case "tool_call": case "tool_call_update": return tool(u);
    case "plan": return plan(u.entries);
    case "config_option_update": return options(u.configOptions);
    case "usage_update": return usage(u);
    case "available_commands_update": S.commands = u.availableCommands || []; return;
    case "session_info_update": if (u.title) named(u.title); return;
    default: return;
  }
}
function recv(m) {
  if (m.method !== undefined && m.id !== undefined) return asked(m.id, m.method, m.params || {});
  if (m.method !== undefined) return notified(m.method, m.params);
  const waiting = pending.get(m.id);
  if (!waiting) return;
  pending.delete(m.id);
  if (m.error) waiting.reject(new Error(m.error.message || "error " + m.error.code));
  else waiting.resolve(m.result);
}

// ---- What the tab tells the page --------------------------------------------------------------
async function begun(d) {
  for (const w of pending.values()) w.reject(new Error("the link began again"));
  pending.clear();
  Object.assign(S, { folder: d.folder, session: null, sessions: [], linked: false });
  clear();
  setBusy(false);
  status(null);
  try {
    const r = await call("initialize", {
      protocolVersion: 1,
      clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false, _meta: { "ai.localix/protocol": 4 } },
      clientInfo: { name: "llxterm", title: "Localix Terminal", version: d.version },
    });
    const daemon = (r && r._meta && r._meta["ai.localix/daemon"]) || {};
    for (const h of daemon.harnesses || []) {
      if (h.icon) HARNESS.set(h.id, h.icon);
      READY.set(h.id, h.state || "");
    }
    S.linked = true;
    list();
    await fresh();
  } catch (e) {
    status({ icon: WARN, tone: "bad", words: "localixd did not answer.", detail: e.message, acts: [["Retry", RETRY, relink]] });
  }
}
const TOLD = {
  begun,
  recv,
  closed() {
    S.linked = false;
    status({ icon: PLUG, tone: "warn", words: "localixd stopped.", detail: "Your chats are kept; connect again to go on.", acts: [["Reconnect", RETRY, relink]] });
    for (const w of pending.values()) w.reject(new Error("localixd stopped"));
    pending.clear();
    setBusy(false);
  },
  failed(said) {
    S.linked = false;
    status(said.missing
      ? { icon: PLUG, tone: "warn", words: "Chats reach your agents through", code: "localixd", detail: "and it is not installed here.",
          acts: [["Install", "", () => act({ open: "https://dl.localix.ai" })], ["Check Again", RETRY, relink]] }
      : { icon: WARN, tone: "bad", words: "localixd did not start.", detail: said.why, acts: [["Retry", RETRY, relink]] });
    canWrite();
  },
};
window.A = (name, data) => { if (TOLD[name]) TOLD[name](data); };

// ---- The field's inline menu ------------------------------------------------------------------
const FILE = "M4 2.5h5l3 3v8H4zM9 2.5v3h3";
const FOLDER = "M2.5 4.5h4l1.5 1.5h5.5v6.5h-11z";
const SLASH = "M4.5 2.5h7a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-7a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2zM9.5 5.5l-3 5";
const M = { kind: "", query: "", start: 0, items: [], at: 0, asked: 0 };
// The `/` or `@` word the caret ends, if any: a command only at the start of the message.
function token() {
  const input = $("input");
  const before = input.value.slice(0, input.selectionStart);
  const m = before.match(/(^|\s)([\/@])([^\s]*)$/);
  if (!m || (m[2] === "/" && before.length !== m[0].length - m[1].length)) return null;
  return { kind: m[2], query: m[3], start: before.length - m[3].length - 1 };
}
function shut() {
  M.kind = "";
  $("inline").hidden = true;
  $("input").removeAttribute("aria-activedescendant");
}
async function suggest() {
  const t = S.linked ? token() : null;
  if (!t) return shut();
  Object.assign(M, { kind: t.kind, query: t.query, start: t.start });
  if (t.kind === "/") {
    const q = t.query.toLowerCase();
    const ranked = S.commands.filter((c) => !q || c.name.toLowerCase().includes(q) || (c.description || "").toLowerCase().includes(q))
      .sort((a, b) => Number(!a.name.toLowerCase().startsWith(q)) - Number(!b.name.toLowerCase().startsWith(q)));
    return show(ranked.slice(0, 50).map((c) => ({ glyph: SLASH, name: "/" + c.name, about: c.description || "", text: "/" + c.name + " " })), "Commands",
      S.commands.length ? "No command matches" : "The agent offers no commands yet");
  }
  const asked = ++M.asked;
  let found = [];
  try {
    const r = await call("_ai.localix/files/search", { root: S.folder, query: t.query, limit: 30 });
    found = (r && r.matches) || [];
  } catch (_) {
    found = [];
  }
  if (asked !== M.asked || M.kind !== "@") return;
  show(found.map((f) => {
    const cut = f.path.lastIndexOf("/");
    return { glyph: f.kind === "directory" ? FOLDER : FILE, name: f.path.slice(cut + 1), about: cut > 0 ? f.path.slice(0, cut) : "",
      text: "@" + f.path + (f.kind === "directory" ? "/" : " "), path: f.kind === "directory" ? "" : f.path, inside: f.kind === "directory" };
  }), "Files", "No file matches");
}
// The name with the query's letters in it marked, in order, as the ranker found them.
function marked(name, query) {
  const out = el("b", {});
  let at = 0;
  const q = query.toLowerCase();
  for (const ch of name) {
    const hit = at < q.length && ch.toLowerCase() === q[at];
    if (hit) at++;
    out.append(hit ? el("mark", { text: ch }) : document.createTextNode(ch));
  }
  return out;
}
function show(items, head, none) {
  M.items = items;
  M.at = 0;
  const box = $("inline");
  const rows = items.map((it, i) => {
    const row = el("div.item", { role: "option", id: "opt" + i }, svgPath(it.glyph), marked(it.name, M.query), el("span", { text: it.about, title: it.about }), el("kbd", { text: "↵" }));
    row.addEventListener("mousedown", (e) => { e.preventDefault(); pick(i); });
    row.addEventListener("mousemove", () => mark(i));
    return row;
  });
  box.setAttribute("aria-label", head);
  box.replaceChildren(el("div.items", {}, rows.length ? rows : [el("p.none", { text: none })]));
  box.hidden = false;
  mark(0);
}
function mark(i) {
  const rows = $("inline").querySelectorAll(".item");
  if (!rows.length) return;
  M.at = (i + rows.length) % rows.length;
  rows.forEach((r, j) => r.toggleAttribute("data-active", j === M.at));
  rows[M.at].scrollIntoView({ block: "nearest" });
  $("input").setAttribute("aria-activedescendant", rows[M.at].id);
}
function pick(i) {
  const it = M.items[i];
  if (!it) return;
  const input = $("input");
  const end = input.selectionStart;
  input.value = input.value.slice(0, M.start) + it.text + input.value.slice(end);
  const caret = M.start + it.text.length;
  input.setSelectionRange(caret, caret);
  if (it.path) S.known.add(it.path);
  grow();
  if (it.inside) suggest(); else shut();
}
// What the menu takes from the field's keys while it is open; true when it took one.
function menuKey(e) {
  if (!M.kind || $("inline").hidden) return false;
  if (e.key === "ArrowDown" || e.key === "ArrowUp") { mark(M.at + (e.key === "ArrowDown" ? 1 : -1)); return true; }
  if ((e.key === "Enter" || e.key === "Tab") && M.items.length) { pick(M.at); return true; }
  if (e.key === "Escape") { shut(); return true; }
  return false;
}

// ---- The person's hands -----------------------------------------------------------------------
$("new").append(glyph(G.plus));
$("history").append(glyph(G.clock));
$("new").addEventListener("click", fresh);
$("history").addEventListener("click", (e) => {
  e.stopPropagation();
  if ($("history").getAttribute("aria-expanded") === "true") return closePanel();
  openPanel($("history"), history());
});
$("send").addEventListener("click", () => {
  if (S.busy) return stop();
  const input = $("input");
  const text = input.value;
  input.value = "";
  grow();
  prompt(text);
});
function grow() {
  const input = $("input");
  input.style.height = "28px";
  input.style.height = Math.min(Math.max(input.scrollHeight - 10, 28), 176) + "px";
  canWrite();
}
$("input").addEventListener("input", () => { grow(); suggest(); });
$("surface").addEventListener("mousedown", (e) => {
  if (e.target === $("surface") || e.target.classList.contains("actions")) { e.preventDefault(); $("input").focus(); }
});
$("input").addEventListener("click", suggest);
$("input").addEventListener("blur", () => setTimeout(shut, 120));
$("input").addEventListener("keydown", (e) => {
  if (!e.isComposing && menuKey(e)) { e.preventDefault(); return; }
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    if (!S.busy) $("send").click();
  } else if (e.key === "Escape" && S.busy) {
    e.preventDefault();
    stop();
  }
});
clear();
setBusy(false);
// Loaded: the tab links it to localixd and paints it.
post("r 0 0");
named("New Chat");
across($("pills"));

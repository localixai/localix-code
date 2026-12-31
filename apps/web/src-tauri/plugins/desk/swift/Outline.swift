// The controls of the window and what it says, walked from its top: a question that lies over it first.
import ApplicationServices

/// The answer to `outline`, as the hands read a page's snapshot (`packages/hands/src/probe-replies.ts`).
@available(macOS 13, *)
struct Outline: Encodable, Sendable {
    let epoch, title, url, outline: String
    let elements: [Element]
    /// The things themselves, each with what stands in it, for a program that goes through them; none, they are told in words alone.
    var tree: [Item]?
    /// There is more of them than was gone through.
    var cut: Bool?
    /// Whose window it is: another app may have come in front by what was done.
    var app: Look.App?

    struct Ask: Decodable, Sendable {
        var named, within: String?
        /// Other names it may have been meant by, the likelier first: all are looked for in one walk.
        var also: [String]?
        /// What is to be done with it.
        var op: String?
        /// The one control at a place of the last picture.
        var at: At?
        var place: Where?
        /// A program reads it, and not an agent: nothing of what is there is cut to be told in few words.
        var tree: Bool?
        /// What is scrolled away too.
        var all: Bool?

        var names: [String] { named.map { [$0] + (also ?? []) } ?? [] }
        /// A button that is pressed is found by the page as surely as by a walk through it. A field may be called by what stands beside it.
        var isShort: Bool { op == "click" && within == nil }
    }

    /// Of all of the window, or of what stands `within` one of its controls. To look a name up is no other outline: what the
    /// agent has read holds.
    init(of root: Node, _ app: (node: Node, id: String), _ ask: Ask, mute: Bool, _ refs: inout Refs) throws(Words) {
        let part = try ask.within.map { ref throws(Words) in try refs.node(ref, nil) }
        if part?.gone == true { throw Words("stale: that part of the window is gone") }
        if ask.named == nil { refs.begin() } else { refs.goOn() }
        let title = (root.string(kAXTitleAttribute) ?? "").tidy
        let names = ask.names
        let walked = { (all: Bool, short: Bool, refs: inout Refs) in
            var walk = Walk(refs, all: all, mute: mute, most: ask.named == nil ? Element.most : .max, names: short ? names : [])
            if let part { walk.window(part, over: false) } else { walk.whole(root, of: app.node) }
            refs = walk.refs
            return walk
        }
        var (walk, seen) = (walked(ask.all == true || (ask.named == nil && part != nil), ask.isShort, &refs), [Element]())
        if walk.isShort, !Called.isSure(walk.items, names, refs, page: walk.page, app: app.node) { walk = walked(false, false, &refs) }
        if !names.isEmpty {
            // What is in sight is meant before a row of the same name far down a list, whose end may not be come to.
            seen = names.flatMap { Element.called($0, in: walk.items) }
            if walk.isCut, !seen.contains(where: { $0.role != "text" }) { walk = walked(true, false, &refs) }
        }
        let page = walk.page ?? (part == nil ? nil : Round.page(in: root))
        let url = page.flatMap(Round.address) ?? "app://\(app.id)"
        self.init(Item.untitled(walk.items, title), title: title, url: url, names: names, epoch: refs.epoch, seen: seen, isTree: ask.tree == true)
        cut = walk.isCut || walk.isOver ? true : nil
    }

    /// `seen`: what has one of the names and was in sight already, which the walk may not have come to.
    init(_ walked: [Item], title: String, url: String, names: [String] = [], epoch: String, seen: [Element] = [], isTree: Bool = false) {
        let items = walked.compactMap { isTree ? $0.told(5000) : $0.told() }
        if isTree {
            self.init(epoch: epoch, title: title.first(200), url: url.first(2000), outline: "", elements: [])
            tree = items
            return
        }
        let all = Element.all(of: items)
        var saying: [Element] = []
        for named in names {
            let new = Element.saying(named, in: walked) + seen.filter { $0.role == "text" && $0.isCalled(named) }
            for one in new where !saying.contains(where: { $0.ref == one.ref }) { saying.append(one) }
        }
        // A line that says it among other words is better than nothing.
        if saying.isEmpty, !names.isEmpty, !all.contains(where: { one in names.contains { one.has($0) } }) {
            saying = seen.isEmpty ? names.flatMap { Element.saying($0, among: true, in: walked) } : seen
        }
        self.init(
            epoch: epoch, title: title.first(200), url: url.first(2000), outline: names.isEmpty ? Lines.text(of: items) : "",
            elements: Array((Element.first(all, by: names) + saying).prefix(Element.most))
        )
    }

    init(epoch: String, title: String, url: String, outline: String, elements: [Element]) {
        (self.epoch, self.title, self.url, self.outline, self.elements) = (epoch, title, url, outline, elements)
    }
}

/// The two places a question is about: the window that was looked at, and what the system shows over every app (`Bar.swift`).
enum Where: String, Decodable, Sendable { case app, system }

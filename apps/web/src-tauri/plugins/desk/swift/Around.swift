// The words of the window round the place where the person is, what is scrolled away with them: what is said there is what a
// text is about. By a page's markers in one trip; elsewhere by a walk outwards from the place, the nearest first.
import ApplicationServices
import Foundation

/// The answer to `around`: `before` ends where the place begins, and `after` begins where it ends.
@available(macOS 13, *)
struct Around: Encodable, Equatable, Sendable {
    var before = "", after = ""
    /// How the page begins, where `before` does not reach so far.
    var page = ""
    /// So much there was, as far as it was read.
    var total = 0

    /// How much of its beginning a page is known by.
    static let head = 600

    /// So much of both as `most` lets in: two thirds of it before, and what one leaves is the other's.
    init(_ before: String, _ after: String, page: String? = nil, most: Int) {
        let (was, comes) = (before.utf16.count, after.utf16.count)
        let earlier = min(was, max(most * 2 / 3, most - comes))
        self.before = before.last(earlier)
        self.after = after.first(most - earlier)
        self.page = was > earlier ? (page ?? before).first(Self.head) : ""
        total = was + comes
    }

    /// Round `focus` in `root`; with none, or one as large as the window, from the top. `mute`: a terminal, whose text is all
    /// before the place.
    init(_ focus: Node?, in root: Node, mute: Bool, most: Int) {
        guard let focus, let facts = Facts(focus), facts.role != kAXWindowRole else {
            self.init("", Gather.all(of: root, most: most, time: .milliseconds(1500)), most: most)
            return
        }
        let own = Self.own(facts, mute: mute)
        if let outer = Self.marked(focus, isText: facts.isText || facts.isSecret) {
            self.init([outer.before, own.before].worded, [own.after, outer.after].worded, most: most)
            return
        }
        if own.before.utf16.count >= most {
            self.init(own.before, own.after, most: most)
            return
        }
        var gather = Gather(most: most, time: .milliseconds(1100))
        gather.outwards(from: focus, to: root)
        let before = [gather.before, own.before].worded
        // The walk may not have come so far as the window's top.
        let top = before.utf16.count > most * 2 / 3 ? Gather.all(of: root, most: Self.head, time: .milliseconds(400)) : nil
        self.init(before, [own.after, gather.after].worded, page: top, most: most)
    }

    /// What a long field holds besides what is meant in it.
    private static func own(_ facts: Facts, mute: Bool) -> (before: String, after: String) {
        guard facts.isText, !facts.isSecret, let text = facts.value else { return ("", "") }
        if mute { return (text, "") }
        return beside(Field.meant(of: text as NSString, Field.selected(in: facts.node)), in: text)
    }

    static func beside(_ range: NSRange, in text: String) -> (before: String, after: String) {
        let all = text as NSString
        guard NSMaxRange(range) <= all.length else { return ("", "") }
        return (all.substring(to: range.location), all.substring(from: NSMaxRange(range)))
    }

    /// By the markers of the page the place is in, and of those that page is a frame of. None, where there are none.
    private static func marked(_ focus: Node, isText: Bool) -> (before: String, after: String)? {
        let pages = focus.upwards().filter { $0.string(kAXRoleAttribute) == "AXWebArea" }
        var (inner, out) = (focus, (before: "", after: ""))
        for (at, page) in pages.enumerated() {
            guard let marks = Marks(page) else { return at == 0 ? nil : out }
            var range = at == 0 && !isText ? marks.selected.flatMap { marks.text($0).isEmpty ? nil : $0 } : nil
            if range == nil, inner == page { return ("", marks.text(marks.all)) }
            range = range ?? marks.range(of: inner)
            guard let range else { return at == 0 ? nil : out }
            out = ([marks.before(range), out.before].worded, [out.after, marks.after(range)].worded)
            inner = page
        }
        return pages.isEmpty ? nil : out
    }
}

/// Words gathered on a walk.
@available(macOS 13, *)
struct Gather {
    private var limit: Limit
    private let most: Int
    private var (backwards, onwards) = ([String](), [String]())

    init(most: Int, time: Duration) { (limit, self.most) = (Limit(time, 5000), most) }

    var before: String { backwards.reversed().worded }
    var after: String { onwards.worded }

    static func all(of root: Node, most: Int, time: Duration) -> String {
        var gather = Gather(most: most, time: time)
        var left = most
        gather.onwards = gather.words(of: root, back: false, &left)
        return gather.after
    }

    /// What stands beside the place, then beside what it stands in, and so on to `root`.
    mutating func outwards(from place: Node, to root: Node) {
        var (node, earlier, later) = (place, most, most)
        while node != root, !limit.over, earlier > 0 || later > 0, let up = node.node(kAXParentAttribute) {
            let beside = Facts(up).map { Kids.of($0, all: true) } ?? []
            if let at = beside.firstIndex(of: node) {
                for one in beside[..<at].reversed() where earlier > 0 { backwards += words(of: one, back: true, &earlier) }
                for one in beside[(at + 1)...] where later > 0 { onwards += words(of: one, back: false, &later) }
            }
            node = up
        }
    }

    /// What is under a node, the nearest first: from its end, going `back`.
    private mutating func words(of node: Node, back: Bool, _ left: inout Int, deep: Int = 0) -> [String] {
        guard left > 0, deep < 80, limit.spend(), let facts = Facts(node), !facts.isSecret, !Kids.frame.contains(facts.role) else { return [] }
        if facts.role == "AXWebArea", let marks = Marks(node) {
            let text = marks.text(marks.all)
            return take(back ? text.last(left) : text.first(left), &left)
        }
        if let value = facts.value, !facts.isToggle, !value.tidy.isEmpty {
            return take(back ? value.last(left) : value.first(left), &left)
        }
        let kids = Kids.leaves.contains(facts.role) ? [] : Kids.of(facts, all: true)
        var all: [String] = []
        for kid in back ? kids.reversed() : kids where left > 0 { all += words(of: kid, back: back, &left, deep: deep + 1) }
        // A button by a name of a word or two is the app's; one with more is a row or a card that a person can press.
        let isRead = [kAXHeadingRole, kAXStaticTextRole].contains(facts.role)
        let named = (kids.isEmpty && isRead) || facts.name.split(separator: " ").count > 3
        return all.isEmpty && named ? take(facts.name.first(left), &left) : all
    }

    private func take(_ text: String, _ left: inout Int) -> [String] {
        guard !text.tidy.isEmpty else { return [] }
        left -= text.utf16.count + 1
        return [text]
    }
}

extension Sequence<String> {
    /// A line each, and none for what is empty.
    var worded: String { filter { !$0.isEmpty }.joined(separator: "\n") }
}

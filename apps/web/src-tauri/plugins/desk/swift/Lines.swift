// An outline's lines, as the agent's hands write those of a page (`packages/hands/src/probe/outline.ts`): a thing a line,
// what stands in it one step in, a control with the ref it is acted on by.
import Foundation

struct Lines {
    private struct Line {
        let depth: Int
        let text: String
        let away, isRead: Bool
    }

    /// The characters an outline is held to, and its lines.
    static let most = 7400
    private static let lines = 1500
    /// A control is known by a short name; words say more.
    private static let name = 200
    private static let words = 1500
    /// They are read, and nothing is done with them.
    private static let said: Set = ["text", "heading", "img"]
    private static let end = "… (the outline stops here)"

    private var all: [Line] = []

    static func text(of items: [Item], most: Int = most) -> String {
        var lines = Lines(items)
        // What lies over the rest is told first where not all has room: a page may have it at the end of its elements.
        if lines.size(lines.all) > most {
            var over: [Item] = []
            let rest = lifted(items, &over)
            if !over.isEmpty { lines = Lines(over + rest) }
        }
        return lines.written(most)
    }

    private init(_ items: [Item]) {
        for item in items { add(item, 0) }
    }

    /// The tree without its dialogs, which are put into `over`.
    private static func lifted(_ items: [Item], _ over: inout [Item]) -> [Item] {
        items.compactMap { item in
            if item.role == "dialog" {
                over.append(item)
                return nil
            }
            var left = item
            left.kids = lifted(item.kids, &over)
            return left
        }
    }

    private mutating func add(_ item: Item, _ depth: Int) {
        guard let role = item.role else {
            for kid in item.kids { add(kid, depth) }
            return
        }
        all.append(.init(depth: depth, text: Self.line(item, role), away: item.away, isRead: Self.said.contains(role)))
        for kid in item.kids { add(kid, depth + 1) }
        if item.more > 0 { all.append(.init(depth: depth + 1, text: "… \(item.more) more, out of sight", away: false, isRead: true)) }
    }

    static func line(_ item: Item, _ role: String) -> String {
        let isWords = role == "text"
        var line = role
        let name = (isWords ? item.words : item.name).tidy
        if !name.isEmpty { line += " \"\(name.first(isWords ? words : Self.name))\"" }
        for state in item.states where !isWords { line += " [\(state)]" }
        if let ref = item.ref, !Self.said.contains(role) { line += " [ref=\(ref)]" }
        if !isWords, let value = item.value, !value.tidy.isEmpty, value.tidy != name { line += ": \(value.shown.first(Self.name))" }
        return line
    }

    /// As much as `most` lets in. Words that are scrolled away go first, and what else is with them; then it stops.
    private func written(_ most: Int) -> String {
        var kept = all
        if size(kept) > most { kept.removeAll { $0.away && $0.isRead } }
        if size(kept) > most { kept.removeAll(where: \.away) }
        var (out, left) = ([String](), most - Self.end.utf16.count - 1)
        let whole = kept.count <= Self.lines && size(kept) <= most
        for line in kept.prefix(Self.lines) {
            let text = Self.written(line)
            left -= text.utf16.count + 1
            if !whole, left < 0 { break }
            out.append(text)
        }
        return (whole ? out : out + [Self.end]).joined(separator: "\n")
    }

    private func size(_ lines: [Line]) -> Int { lines.reduce(0) { $0 + Self.written($1).utf16.count + 1 } }

    private static func written(_ line: Line) -> String {
        String(repeating: "  ", count: min(line.depth, 12)) + "- " + line.text
    }
}

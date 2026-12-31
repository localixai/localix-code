// A name looked for in a page by the page itself: it goes through its elements in its own program and answers in one trip, where to
// walk it takes one for each. Only a control that is found so beyond doubt is taken; for anything else the page is walked as ever.
import ApplicationServices

@available(macOS 13, *)
enum Called {
    /// A name that more things have is a word of the page, and no control's.
    private static let most = 40

    /// The elements that say one of `names`, and all they stand in, out to the page. None, where it cannot say, none does, or it has
    /// another page inside, which it does not look through.
    static func ways(to names: [String], in page: Node) -> Set<Node>? {
        guard let frames = found("AXFrameSearchKey", in: page, most: 1), frames.isEmpty else { return nil }
        var ways = Set([page])
        for name in names {
            guard let all = found("AXAnyTypeSearchKey", saying: name, in: page, most: most), all.count < most else { return nil }
            for node in all {
                var next = Optional(node)
                while let one = next, ways.insert(one).inserted { next = one.node(kAXParentAttribute) }
            }
        }
        return ways.count > 1 ? ways : nil
    }

    private static func found(_ key: String, saying text: String? = nil, in page: Node, most: Int) -> [Node]? {
        var ask: [String: Any] = ["AXSearchKey": key, "AXDirection": "AXDirectionNext", "AXResultsLimit": most]
        ask["AXSearchText"] = text
        let told = page.told("AXUIElementsForSearchPredicate", for: ask as CFDictionary)
        return told.error == .success ? (told.value as? [AnyObject] ?? []).compactMap { Node($0) } : nil
    }

    /// Whether a short walk has found what is meant, and a whole one would find nothing else: one control alone has the name, none of
    /// the words beside it may be a field's label, and it stands in the page's sight with no question over the page.
    static func isSure(_ items: [Item], _ names: [String], _ refs: Refs, page: Node?, app: Node) -> Bool {
        let told = items.compactMap { $0.told() }
        guard let page, let ref = only(told, names), let node = try? refs.node(ref, nil), let place = node.frame, let whole = page.frame,
              let top = hit(CGPoint(x: place.midX, y: place.midY), in: app), node.holds(top),
              let middle = hit(CGPoint(x: whole.midX, y: whole.midY), in: app) else { return false }
        return !middle.upwards().contains { Facts($0)?.isDialog == true }
    }

    /// The ref of the one control that has the first of the names that any has; none, where there are several, or words alone say it too.
    static func only(_ items: [Item], _ names: [String]) -> String? {
        for name in names {
            let all = Element.all(of: items).filter { $0.isCalled(name) }
            guard let one = all.first else { continue }
            return all.count == 1 && one.away != true && !isBeside(items, name) ? one.ref : nil
        }
        return nil
    }

    /// Words that say the name and stand in no control: a field may be called by them.
    private static func isBeside(_ items: [Item], _ name: String) -> Bool {
        let letters = { (words: String) in words.lowercased().filter { $0.isLetter || $0.isNumber } }
        return items.contains { item in
            if item.role.map(Item.controls.contains) == true { return false }
            return (item.role == "text" && letters(item.words) == letters(name)) || isBeside(item.kids, name)
        }
    }

    private static func hit(_ point: CGPoint, in app: Node) -> Node? {
        var found: AXUIElement?
        let error = app.there { AXUIElementCopyElementAtPosition(app.raw, Float(point.x), Float(point.y), &found) }
        return error == .success ? found.map { Node($0) } : nil
    }
}

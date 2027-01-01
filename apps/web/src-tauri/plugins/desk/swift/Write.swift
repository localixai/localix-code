// A text written into a field, and what the field shows of it after. One may write it its own way, a phone number in brackets,
// and that is what was asked for; another thing in its place is told of as it is.
import AppKit
import ApplicationServices

@available(macOS 13, *)
extension Hand {
    func type(_ text: String, into facts: Facts) async throws(Words) -> String? {
        let node = facts.node
        if facts.isSecret { throw Words("it holds a secret: the person types that themself") }
        // A page goes by its own names, which change as one writes.
        if let named, !named.isEmpty, facts.label != named, await off({ !node.upwards().contains { $0.string(kAXRoleAttribute) == "AXWebArea" } }) {
            throw Words("stale: another field stands there now")
        }
        if facts.isToggle {
            try await toggle(facts, text)
            return nil
        }
        if facts.role == kAXPopUpButtonRole { return try await select(text, in: facts, asked: false) }
        let was = await off { Was(node) }
        if was.isNumber { return try await number(text, in: node, inPage: was.inPage) }
        if was.isDate { return try await date(text, in: node, inPage: was.inPage) }
        if !facts.isText, facts.subrole == kAXSearchFieldSubrole { return try await type(text, into: try await unfold(facts)) }
        guard facts.isText || was.settable else { throw Words("nothing can be typed into \(Self.said(facts))") }
        if let file = await file(namedIn: facts) { return try await rename(file, in: node, to: text) }
        if text.contains("/"), await off({ Panel.isName(node) }) {
            let name = try await enter(text)
            return name.isEmpty ? nil : try await type(name, into: facts)
        }
        // It was written before it was looked for anew.
        if !was.inPage, !text.isEmpty, await off({ node.string(kAXValueAttribute) == text }) { return nil }
        // A page may write what a field is told to hold into the one with the caret, so there the caret has to be in it first.
        let isBehind = await behind()
        let hasCaret = isBehind && !was.inPage ? false : await focus(node)
        // A list draws its rows anew once the one before is left, a little after the caret has come.
        if hasCaret, was.inRow { await rests() }
        try await stands(facts, was)
        if was.settable, hasCaret || !was.inPage, await off({ node.set(kAXValueAttribute, text as CFString) }), case var shown = await shows(text, node), shown.isTaken {
            if was.inRow {
                _ = await does(kAXConfirmAction, node)
                await rests()
                let now: @Sendable () async -> Showing = { await off { was.shown(text, as: facts) } }
                _ = await Paste.until(within: Self.soon) { await now().isTaken }
                shown = await now()
                // A day that is written in numbers is shown by the name of its month.
                if case let .another(now) = shown, !now.isEmpty, now != was.text { return "It shows \"\(now.shown.first(80))\"." }
                if !shown.isTaken, await !off({ was.isStill(facts) }) { return "The app has drawn \"\(facts.label.first(60))\" anew, and whether it has the text is not known: look at it." }
            }
            guard shown.isTaken else { throw Words("the app put back what was there") }
            return hasCaret || was.inPage ? shown.said : "The field shows it, but whether the app has taken it is not known: look at what it changes."
        }
        if !was.inPage, await off({ was.shown(text, as: facts).isTaken }) { return nil }
        try await stands(facts, was)
        return try await paste(text, over: node)
    }

    /// An app may draw its fields anew as the caret leaves one or as one is taken, and a node stands for the next of them then: what is meant for the one
    /// is not written into the other. It is looked for again by whoever asked.
    private func stands(_ facts: Facts, _ was: Was) async throws(Words) {
        guard await off({ was.isStill(facts) }) else { throw Words("stale: the control is gone") }
    }

    /// A search that is folded into its icon, where a window has no room for it: pressed, it is a field, and has the caret.
    private func unfold(_ facts: Facts) async throws(Words) -> Facts {
        try await press(facts.node)
        let app = app
        let field: @Sendable () async -> Facts? = { await off { (try? Field.focus(in: app)).flatMap { Facts($0) } } }
        guard await Paste.until(within: .seconds(1), { await field()?.isText == true }), let now = await field() else {
            throw Words("\(Self.said(facts)) was pressed, and no field opened")
        }
        return now
    }

    /// What is in a control before it is written into.
    private struct Was: Sendable {
        let isNumber, isDate, settable, inPage: Bool
        let text: String
        /// The list or the pane it stands in, which stays as the app draws its fields anew.
        let holder: Node?
        /// It is one of the names or values of a list: the app takes a new one as it is confirmed, and shows it before that.
        let inRow: Bool

        init(_ node: Node) {
            let above = node.upwards().map { (node: $0, role: $0.string(kAXRoleAttribute) ?? "") }
            let (value, round) = (node.value(kAXValueAttribute), above.map(\.role))
            holder = above.first { Self.holds.contains($0.role) }?.node
            text = value as? String ?? ""
            (isNumber, isDate) = (value is NSNumber, value is Date || node.string(kAXRoleAttribute).map(Facts.dates.contains) == true)
            settable = node.settable(kAXValueAttribute)
            inPage = round.contains("AXWebArea")
            inRow = !inPage && round.contains { $0 == kAXRowRole || $0 == kAXCellRole }
        }

        private static let holds: Set = [kAXTableRole, kAXOutlineRole, kAXListRole, kAXScrollAreaRole, kAXWindowRole]

        /// The node is the field that it was. A page goes by its own names, which change as one writes.
        func isStill(_ facts: Facts) -> Bool {
            if inPage { return !facts.node.gone }
            return Facts(facts.node).map { $0.role == facts.role && $0.label == facts.label } == true
        }

        /// What the field of that name shows of a text: the node itself, or the one that stands for it by now.
        func shown(_ text: String, as facts: Facts) -> Showing {
            let shows = { (node: Node) in Showing(node.string(kAXValueAttribute) ?? "", of: text) }
            if inPage || isStill(facts) { return shows(facts.node) }
            guard !facts.label.isEmpty, let holder else { return .another("") }
            var (line, limit, first) = ([holder], Limit(.milliseconds(300), 600), Showing?.none)
            while !line.isEmpty, !limit.over {
                var next: [Node] = []
                for node in line where limit.spend() {
                    guard let now = Facts(node) else { continue }
                    if now.role == facts.role, now.label == facts.label {
                        let it = shows(node)
                        if it.isTaken { return it }
                        first = first ?? it
                    }
                    if !Kids.leaves.contains(now.role) { next += node.nodes(kAXChildrenAttribute, most: 100) }
                }
                line = next
            }
            return first ?? .another("")
        }
    }

    /// What a field shows of a text it was given.
    enum Showing: Equatable {
        case it
        /// The same letters and numbers, with signs or capitals of its own.
        case written(String)
        case another(String)

        init(_ shown: String, of text: String) {
            self = Hand.same(shown, text) ? .it : Hand.alike(shown, text) ? .written(shown) : .another(shown)
        }

        var isTaken: Bool { if case .another = self { false } else { true } }

        /// What the agent is to know of it.
        var said: String? { if case let .written(shown) = self { "It shows \"\(shown.shown.first(80))\"." } else { nil } }
    }

    /// The field has the text, and has it still a moment later: a page may put its own back. In a form that is looked at once all of it is written.
    private func shows(_ text: String, _ node: Node) async -> Showing {
        let now: @Sendable () async -> Showing = { await off { Showing(node.string(kAXValueAttribute) ?? "", of: text) } }
        guard await Paste.until(within: Self.soon, { await now().isTaken }) else { return await now() }
        if let form {
            let name = await off { Facts(node)?.label ?? "" }
            await form.wrote(text, into: node, as: name)
            return .it
        }
        try? await Task.sleep(for: .milliseconds(80))
        return await now()
    }

    /// A mask puts brackets round what is typed, or makes capitals of it.
    static func alike(_ shown: String, _ text: String) -> Bool {
        let letters = { (text: String) in text.lowercased().filter { $0.isLetter || $0.isNumber } }
        return !letters(text).isEmpty && letters(shown) == letters(text)
    }

    /// The ends of lines are a field's own.
    static func same(_ one: String, _ other: String) -> Bool {
        let lines = { (text: String) in
            text.plain.split(whereSeparator: \.isNewline).map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
        }
        return lines(one) == lines(other)
    }

    /// All that is in the field is selected and typed over, as a person would.
    @discardableResult
    func paste(_ text: String, over node: Node) async throws(Words) -> String? {
        try await front()
        if await !focus(node) { try await press(node) }
        // The keys go where the caret is: nothing is selected or put before it is known to be there.
        let app = app
        guard await Paste.until(within: Self.soon, { await off { Self.caret(in: node, of: app) } }) else {
            throw Words("the caret does not go into that field")
        }
        Chord("Meta+A")?.press(in: app)
        try? await Task.sleep(for: .milliseconds(80))
        if text.isEmpty {
            Chord("Backspace")?.press(in: app)
        } else if await clipboard.put(text, landed: { Showing(node.string(kAXValueAttribute) ?? "", of: text).isTaken }) == .no {
            let now = await off { node.string(kAXValueAttribute) ?? "" }
            throw Words(now.isEmpty ? "the app did not take the text" : "the text was typed, and the field shows \"\(now.shown.first(80))\" instead")
        }
        let shown = await shows(text, node)
        guard case let .another(now) = shown else { return shown.said }
        throw Words("the text was typed, and the field shows \(now.isEmpty ? "nothing" : "\"\(now.shown.first(80))\"") instead")
    }

    /// Whether a text can go where the keys do: into a field, or into a page, which may draw a field of its own. A window with
    /// buttons alone, a calculator's, takes none, and says nothing of it.
    /// `round`: the roles it stands in, its own first.
    static func takesText(in round: [String], settable: Bool) -> Bool {
        settable || round.first.map(Facts.texts.contains) == true || round.contains("AXWebArea")
    }

    /// Numbers and the signs between them: a calculator takes them with no field, and to no other app they are a command.
    static func isReckoned(_ text: String) -> Bool { text.count <= 200 && text.allSatisfy { $0.isASCII && ($0.isNumber || "+-*/=.,()% ".contains($0)) } }

    /// Whether the app's window has the keys of a calculator to press: in any other, numbers with no field for them would be lost.
    private static func hasKeypad(_ app: pid_t) -> Bool {
        guard let window = Node(app: app).node(kAXFocusedWindowAttribute) else { return false }
        var (line, found, limit) = ([window], Set<String>(), Limit(.milliseconds(400), 400))
        while !line.isEmpty, found.count < 3, !limit.over {
            var next: [Node] = []
            for node in line where limit.spend() {
                guard let facts = Facts(node) else { continue }
                if facts.role == kAXButtonRole, ["7", "8", "9"].contains(facts.name) { found.insert(facts.name) }
                if !Kids.leaves.contains(facts.role) { next += node.nodes(kAXChildrenAttribute, most: 60) }
            }
            line = next
        }
        return found.count == 3
    }

    private func reckon(_ text: String) async -> String? {
        for sign in text where sign != " " {
            Chord(String(sign))?.press(in: app)
            try? await Task.sleep(for: .milliseconds(20))
        }
        return nil
    }

    static func isTerminal(_ app: pid_t) -> Bool { NSRunningApplication(processIdentifier: app).map(Field.terminal) == true }

    /// `text` where the caret is. What it says is what the agent is to know beside that it was typed.
    func insert(_ text: String) async throws(Words) -> String? {
        guard !text.isEmpty else { return nil }
        try await front()
        let app = app
        let caret = await off { (try? Field.focus(in: app)).flatMap { Facts($0) } }
        if caret?.isSecret == true { throw Words("it holds a secret: the person types that themself") }
        // An app of keys alone, a calculator, may say of nothing that it has the caret.
        if caret == nil, Self.isReckoned(text), await off({ Self.hasKeypad(app) }) { return await reckon(text) }
        // A terminal says of no field that it takes a text.
        if let caret, !Self.isTerminal(app), await !off({
            let round = [caret.role] + caret.node.upwards().compactMap { $0.string(kAXRoleAttribute) }
            return Self.takesText(in: round, settable: caret.node.settable(kAXValueAttribute))
        }) {
            if Self.isReckoned(text), await off({ Self.hasKeypad(app) }) { return await reckon(text) }
            throw Words("nothing was typed: no field has the caret here. Click a field first; an app that takes keys with none, as a calculator does, is told them by `press`: press(...'12*3=')")
        }
        let node = caret?.node
        let before = node?.string(kAXValueAttribute)
        let took = await clipboard.put(text) {
            let now = node?.string(kAXValueAttribute)
            return now != before && now?.plain.contains(text.plain) == true
        }
        if took == .no { throw Words("the app did not take the text") }
        return took == .seen ? nil : "It is not seen in any field: look whether it is there."
    }

    func focus(_ node: Node) async -> Bool {
        let app = app
        if await behind() { return await enter(node) }
        guard await off({ node.set(kAXFocusedAttribute, kCFBooleanTrue) }) else { return false }
        return await Paste.until(within: Self.soon) { await off { Self.caret(in: node, of: app) } }
    }

    /// The caret comes into a field as it is told what is selected there. Told to have the focus, a page brings its app in
    /// front.
    private func enter(_ node: Node) async -> Bool {
        let told = await off { () -> Bool in
            var start = CFRange(location: 0, length: 0)
            return AXValueCreate(.cfRange, &start).map { node.set(kAXSelectedTextRangeAttribute, $0) } == true
        }
        guard told else { return false }
        return await Paste.until(within: Self.soon) { await off { node.flag(kAXFocusedAttribute) == true } }
    }

    static func caret(in node: Node, of app: pid_t) -> Bool {
        guard let now = try? Field.focus(in: app) else { return false }
        return node == now || node.holds(now)
    }
}

extension String {
    /// As it is put in a terminal: without the end of the line, which would run it. None, where it has several.
    var command: String? {
        let text = trimmingCharacters(in: .newlines)
        return text.contains(where: \.isNewline) ? nil : text
    }
}

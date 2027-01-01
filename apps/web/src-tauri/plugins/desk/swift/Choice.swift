// One of several, by its words: in a menu that a button opens, among radio buttons and tabs, in a list or a table.
import ApplicationServices
import Foundation

@available(macOS 13, *)
extension Hand {
    private struct Option: Sendable {
        let node: Node
        let words: String
    }

    /// An open menu that has told nothing of its items for so long never does; and an app whose menu was such has no other: it is not waited for again.
    private static let silent = Duration.milliseconds(200)
    @MainActor private static var mutes: Set<pid_t> = []
    /// When something was picked last in each app.
    @MainActor private static var since: [pid_t: ContinuousClock.Instant] = [:]
    /// Letters that were typed are the menu's own by then: Return comes after them in the same line of keys.
    private static let typed = Duration.milliseconds(40)

    /// What is pressed for a choice does what it says, and whether the person is asked is told by its words: one that was named
    /// by a part of them, or stands in a list where rows are only chosen, is told of by its whole name first.
    static func isToTell(_ words: String, wanted: String, asked: Bool, isCommand: Bool) -> Bool {
        !asked && (isCommand || words.tidy.lowercased() != wanted.tidy.lowercased())
    }

    private static func called(_ one: Option) -> Words { Words("called: \(one.words.first(200))") }

    /// `asked`: it was named in full, and the person has agreed to it where they had to.
    func select(_ wanted: String, in facts: Facts, asked: Bool) async throws(Words) -> String? {
        let node = facts.node
        switch facts.role {
        case kAXPopUpButtonRole, kAXMenuButtonRole: try await fromMenu(wanted, of: node, asked: asked, hasCommands: facts.role == kAXMenuButtonRole)
        // It takes what is typed, one of its own or not.
        case kAXComboBoxRole, kAXTextFieldRole: return try await act("type", on: node, to: nil, wanted)
        default:
            let options = await off { Self.options(in: node) }
            let one = try Self.one(wanted, of: options)
            if await chosen(one.node) { return nil }
            let role = await off { one.node.string(kAXRoleAttribute) } ?? ""
            let isCommand = [kAXButtonRole, kAXMenuItemRole, "AXLink"].contains(role)
            if isCommand, Self.isToTell(one.words, wanted: wanted, asked: asked, isCommand: true) { throw Self.called(one) }
            if await does(kAXPressAction, one.node) { return nil }
            try await press(one.node)
        }
        return nil
    }

    /// How it is said that a list has none of those words.
    private static let none = "no option "
    /// What was chosen before it may bring it another list, as a country does its cities, in the app's own time.
    private static let brought = Duration.milliseconds(400)

    private func fromMenu(_ wanted: String, of node: Node, asked: Bool, hasCommands: Bool) async throws(Words) {
        let app = app
        // A list that is replaced while its menu is open goes on showing what it had. In a form that is seen at its end.
        let left = await MainActor.run { Self.since[app].map { ContinuousClock.now.duration(to: $0 + Self.brought) } } ?? .zero
        if left > .zero, form == nil { try? await Task.sleep(for: left) }
        do throws(Words) { try await picked(wanted, of: node, asked: asked, hasCommands: hasCommands) } catch {
            // It may take longer to come, or there is none.
            guard error.said.hasPrefix(Self.none) else { throw error }
            try? await Task.sleep(for: Self.brought)
            try await picked(wanted, of: node, asked: asked, hasCommands: hasCommands)
        }
        await MainActor.run { Self.since[app] = .now }
        if let form {
            let name = await off { Facts(node)?.label ?? "" }
            await form.wrote(wanted, into: node, as: name, isPicked: true)
        }
    }

    private func picked(_ wanted: String, of node: Node, asked: Bool, hasCommands: Bool) async throws(Words) {
        let has: @Sendable () -> String = { (node.string(kAXValueAttribute) ?? node.string(kAXTitleAttribute) ?? "").tidy }
        let was = await off(has)
        if was.lowercased() == wanted.tidy.lowercased() { return }
        try await front()
        let app = app
        var options = await off { Self.menu(of: node) }
        let opened = options.isEmpty
        // The one that was picked from before may still be fading away: letters typed by it would go into the page.
        let others = await off { Window.menuIds(of: app) }
        let isOpen: @Sendable () async -> Bool = { await off { !Window.menuIds(of: app).isSubset(of: others) } }
        if opened {
            guard await does(kAXPressAction, node) else { throw Words("it opens no list to pick from") }
            var open: ContinuousClock.Instant?
            let silent = await MainActor.run { Self.mutes.contains(app) } ? .zero : Self.silent
            _ = await Paste.until {
                options = await off { Self.menu(of: node, or: Node(app: app)) }
                if !options.isEmpty { return true }
                // Some open it and never say what is in it.
                if open == nil, await isOpen() { open = .now }
                return open.map { $0.duration(to: .now) >= silent } == true
            }
        }
        // Letters typed with no menu open would go into the page.
        if opened, options.isEmpty, await isOpen() {
            // What letters pick in it is seen only once it is done, which is too late for a command.
            guard !hasCommands else {
                Chord("Escape")?.press(in: app)
                throw Words("its menu does not say what is in it: open it with a click, take a `screenshot` and press the place")
            }
            await MainActor.run { _ = Self.mutes.insert(app) }
            return try await typed(wanted, has)
        }
        let one: Option
        do throws(Words) {
            one = try Self.one(wanted, of: options)
            if Self.isToTell(one.words, wanted: wanted, asked: asked, isCommand: false) { throw Self.called(one) }
        } catch {
            if opened { Chord("Escape")?.press(in: app) }
            throw error
        }
        guard await off({ one.node.perform(kAXPressAction) || one.node.perform(kAXPickAction) }) else {
            if opened { Chord("Escape")?.press(in: app) }
            throw Words("\"\(one.words.first(60))\" cannot be picked")
        }
        // A button with a menu of commands goes by the same name after.
        _ = await Paste.until(within: .milliseconds(500)) { await off(has) != was }
    }

    /// The menu is open and says nothing of what is in it: the option is found by its letters, as a person does it.
    private func typed(_ wanted: String, _ has: @escaping @Sendable () -> String) async throws(Words) {
        for letter in wanted.tidy.first(80) { Chord(String(letter))?.press(in: app) }
        try? await Task.sleep(for: Self.typed)
        Chord("Return")?.press(in: app)
        let took = await Paste.until(within: .milliseconds(700)) { await off { Self.found(wanted, in: [has()]) != nil } }
        let now = await off(has)
        if !took { throw Words("\(Self.none)\"\(wanted.tidy.first(80))\" was picked; it is \"\(now.first(60))\" now") }
    }

    /// The items of the menu a button has open, which some apps hang on the app and not on the button.
    private static func menu(of node: Node, or app: Node? = nil) -> [Option] {
        for holder in [node, app].compactMap({ $0 }) {
            for kid in holder.nodes(kAXChildrenAttribute, most: 50) where kid.string(kAXRoleAttribute) == kAXMenuRole {
                let items = kid.nodes(kAXChildrenAttribute, most: 500).compactMap { Facts($0) }.filter(\.enabled)
                let options = items.map { Option(node: $0.node, words: $0.label) }.filter { !$0.words.isEmpty }
                if !options.isEmpty { return options }
            }
        }
        return []
    }

    /// What of a list, a table or a group is picked: a row by the words in it.
    private static func options(in root: Node) -> [Option] {
        let picked: Set = [kAXRowRole, kAXRadioButtonRole, kAXCheckBoxRole, kAXMenuItemRole, kAXButtonRole, kAXCellRole, "AXLink"]
        var (all, limit) = ([Option](), Limit(.milliseconds(1500), 2000))
        func gather(_ node: Node, _ deep: Int, inList: Bool) {
            guard deep < 20, all.count < 500, limit.spend(), let facts = Facts(node) else { return }
            if deep > 0, picked.contains(facts.role) || inList {
                let words = facts.name.isEmpty ? Gather.all(of: node, most: 300, time: .milliseconds(100)).tidy : facts.name
                if !words.isEmpty { return all.append(Option(node: node, words: words)) }
            }
            for kid in Kids.of(facts, all: true) { gather(kid, deep + 1, inList: facts.role == kAXListRole) }
        }
        gather(root, 0, inList: false)
        return all
    }

    private static func one(_ wanted: String, of options: [Option]) throws(Words) -> Option {
        if let at = found(wanted, in: options.map(\.words)) { return options[at] }
        let names = options.prefix(20).map { $0.words.first(60) }.joined(separator: ", ")
        throw Words("\(none)\"\(wanted.tidy.first(80))\"; there are: \(names.isEmpty ? "none" : names)")
    }

    /// The option of these words: exactly, else in another case, else the only one that has them among its own.
    static func found(_ wanted: String, in options: [String]) -> Int? {
        let wanted = wanted.tidy
        guard !wanted.isEmpty else { return nil }
        let (lower, all) = (wanted.lowercased(), options.map(\.tidy))
        if let at = all.firstIndex(of: wanted) ?? all.firstIndex(where: { $0.lowercased() == lower }) { return at }
        let holding = all.indices.filter { all[$0].lowercased().contains(lower) }
        return holding.count == 1 ? holding[0] : nil
    }
}

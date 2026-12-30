// What is done with a control: first as the app itself lets it be done, then with the pointer or the clipboard, as a person
// would. What was done is read back where it can be, so that it is never said to be done and is not. A secret is never written.
import AppKit
import ApplicationServices

/// The question `act`.
struct ActAsk: Decodable, Sendable {
    let op: String
    var ref, epoch, value: String?
    /// A place of the last picture where no control stands.
    var at: At?
    var place: Where?
    /// The person was asked about this very act, and said yes.
    var asked: Bool?

    /// What may bring another page. A text that is written brings none.
    static let presses: Set = ["click", "double"]
}

@available(macOS 13, *)
struct Hand: Sendable {
    let app: pid_t
    let clipboard: Paste
    /// The person is in another window: nothing is opened over it, and the app does not come in front of it.
    let behind: @MainActor @Sendable () async -> Bool
    /// Has the app come in front with the keys its own: only then can it be clicked, pasted or typed into.
    let front: @MainActor @Sendable () async throws(Words) -> Void
    /// Has it come in front, whoever has the keys: the wheel turns what is under the pointer.
    let inSight: @MainActor @Sendable () async throws(Words) -> Void

    static let soon = Duration.milliseconds(500)
    /// A form may keep a button off until its server has said yes.
    private static let turningOn = Duration.seconds(3)

    /// `to`: where a drag lets go. What it says is what the agent is to know beside that it was done.
    func act(_ op: String, on node: Node, to: Node?, _ value: String, asked: Bool = false) async throws(Words) -> String? {
        guard let facts = await off({ Facts(node) }) else { throw Words("stale: the control is gone") }
        if op != "hover" { try await enabled(facts) }
        let app = app
        switch op {
        case "hover": await Pointer.move(to: try await point(of: node))
        // The field of a terminal is all that ever stood in it: what is typed goes to its caret, and replaces nothing.
        case "type" where Self.isTerminal(app): return try await insert(value)
        case "type": return try await type(value, into: facts)
        case "select": return try await select(value, in: facts, asked: asked)
        case "click": return try await click(facts)
        case "double":
            if let cover = await off({ Self.cover(of: facts, in: app) }) { throw cover }
            if await !opens(node) { try await press(node, times: 2) }
        case "context":
            if await behind() { try await front() }
            if let cover = await off({ Self.cover(of: facts, in: app) }) { throw cover }
            if await !does(kAXShowMenuAction, node) { try await press(node, .right) }
        case "drag":
            guard let to else { throw Words("a drag needs the ref of the control it lets go over, as its value") }
            return try await drag(node, to: to, asked: asked)
        default: throw Words("there is no way to \(op.first(20)) a control here")
        }
        return nil
    }

    func does(_ action: String, _ node: Node) async -> Bool {
        await off { node.actions.contains(action) && node.perform(action) }
    }

    private func enabled(_ facts: Facts) async throws(Words) {
        let node = facts.node
        if facts.enabled { return }
        guard await Paste.until(within: Self.turningOn, { await off { node.flag(kAXEnabledAttribute) != false } }) else {
            throw Words("disabled: the app has turned \(Self.said(facts)) off")
        }
    }

    static func said(_ facts: Facts) -> String {
        let role = Item.role(facts.role, facts.subrole) ?? "control"
        return facts.name.isEmpty ? "the \(role)" : "the \(role) \"\(facts.name.first(60))\""
    }

    func toggle(_ facts: Facts, _ text: String) async throws(Words) {
        guard let on = Self.on(text) else { throw Words("\(Self.said(facts)) takes \"true\" or \"false\"") }
        let (node, want) = (facts.node, String(on))
        let stands: @Sendable () async -> Bool = { await off { Facts.state(of: node.value(kAXValueAttribute)) == want } }
        if await stands() { return }
        if !on, facts.role == kAXRadioButtonRole { throw Words("a radio button is turned off by another one of its group") }
        // It may be slow to show that it has heard: a second press would undo the first.
        if await does(kAXPressAction, node), await Paste.until(within: Self.soon * 2, stands) { return }
        try await press(node)
        guard await Paste.until(within: Self.soon, stands) else { throw Words("\(Self.said(facts)) did not change") }
    }

    static func on(_ text: String) -> Bool? {
        switch text.tidy.lowercased() {
        case "true", "on", "yes", "1": true
        case "false", "off", "no", "0": false
        default: nil
        }
    }
}

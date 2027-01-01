// What is done with a control: first as the app itself lets it be done, then with the pointer or the clipboard, as a person
// would. What was done is read back where it can be, so that it is never said to be done and is not. A secret is never written.
import AppKit
import ApplicationServices

/// The question `act`.
@available(macOS 13, *)
struct ActAsk: Decodable, Sendable {
    let op: String
    var ref, epoch, value: String?
    /// A place of the last picture where no control stands.
    var at: At?
    var place: Where?
    /// The person was asked about this very act, and said yes.
    var asked: Bool?
    /// Another field of the same form is written right after (`Form.swift`).
    var more: Bool?
    /// What a field was called as it was read: an app that draws its lines anew has the same control stand for another of them.
    var named: String?

    /// What may bring another page. A text that is written brings none.
    static let presses: Set = ["click", "double"]
    static let writes: Set = ["type", "select"]

    /// How much of what it comes to is waited for before the next step. A field was seen to have its text by then. What opens a menu,
    /// a file or what shows under a pointer is waited for whole: the answer says whether a menu is open.
    var until: Quiet.Until {
        switch op {
        case "insert", "type": .taken
        case "click", "select": .begun
        default: .still
        }
    }
}

/// A control as it stands before it is pressed, and what shows that it was: where a box or a tab stands, and what its page says, which
/// comes in one trip. A page changes its words with no word to anybody (Chrome tells of the focus alone).
@available(macOS 13, *)
struct Pressed: Sendable {
    private let box, page: Node?
    private let was: [Int]
    /// A page that takes longer to say its words, a book of a page, is not asked for them again and again: Chrome needs 70 for 650,000
    /// letters, and 2 for 6000.
    private static let soon = Duration.milliseconds(5)
    /// That page.
    let slow: Node?

    /// Its page may bring more than it tells.
    let inPage: Bool
    /// It is the one that is chosen already, a tab or a row: a press on it leads nowhere.
    let isChosen: Bool

    /// `slow`: the page that was so before.
    init?(_ node: Node, slow: Node?) {
        guard let facts = Facts(node) else { return nil }
        let page = node.upwards().first { $0.string(kAXRoleAttribute) == "AXWebArea" }
        (box, inPage) = (facts.isToggle ? node : nil, page != nil)
        isChosen = facts.selected || (facts.role == kAXRadioButtonRole && facts.value == "true")
        let from = ContinuousClock.now
        was = Self.state(box, page == slow ? nil : page)
        self.slow = from.duration(to: .now) < Self.soon ? slow : page
        self.page = page == self.slow ? nil : page
    }

    /// What has the keys in an app; none, where it does not say.
    init?(in app: pid_t, slow: Node?) {
        guard let focus = try? Field.focus(in: app) else { return nil }
        self.init(focus, slow: slow)
    }

    /// It is not as it was.
    var shows: Bool { (box != nil || page != nil) && Self.state(box, page) != was }

    /// Of what a page says no more than its sum is kept.
    private static func state(_ box: Node?, _ page: Node?) -> [Int] {
        [Facts.state(of: box?.value(kAXValueAttribute)).hashValue, page.flatMap(Marks.init).map { $0.text($0.all) }.hashValue]
    }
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
    /// Until the app has come to rest: what it draws anew once a field is left, or taken, is there.
    var rests: @MainActor @Sendable () async -> Void = { try? await Task.sleep(for: .milliseconds(80)) }
    /// The form it writes a field of with others to come, which are all looked at with the last; none, each thing is seen to by itself.
    var form: Form?
    /// What the field that is written into was called as it was read; none, that is not known.
    var named: String?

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

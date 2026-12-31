// Looks where the person is as the shortcut is pressed: the place, what a change there is made to, and the window that all
// that is asked later is about. It refuses only where nothing may be seen, never for want of a text.
import AppKit

/// Why something was not done, in words an agent or a person can read.
@available(macOS 13, *)
struct Words: Error, Equatable {
    let said: String
    init(_ said: String) { self.said = said }

    static let closed = Words("the window is no longer open")
    /// The app does not answer.
    static let silent = Words("silent")
}

/// The window that was looked at, and what was in focus there.
@available(macOS 13, *)
@MainActor
struct Seen {
    /// Another look is of another window, though it be the same.
    let turn: Int
    let app: NSRunningApplication
    let root: Node
    let focus: Node?
    /// Where the person was in it.
    let place: CGRect?
    /// It is another than the one that was looked at.
    var moved = false

    var id: pid_t { app.processIdentifier }

    /// The person has it before them.
    func isInFront() async -> Bool {
        guard app.isActive else { return false }
        let (id, root) = (id, root)
        // A menu of the app's own lies over its window, and takes the keys from it: that is no other window.
        return await off { Node(app: id).node(kAXFocusedWindowAttribute) == root || Window.hasMenu(of: id) }
    }

    /// It is the desktop, which is no window of the Finder's.
    func isDesktop() async -> Bool {
        let root = root
        return app.bundleIdentifier == "com.apple.finder" ? await off { root.string(kAXRoleAttribute) != kAXWindowRole } : false
    }

    /// Whether it can be asked still.
    func stands() async throws(Words) {
        guard !app.isTerminated else { throw .closed }
        let root = root
        if await off({ root.gone }) { throw .closed }
    }
}

@available(macOS 13, *)
@MainActor
struct Looking {
    private(set) var look: Look
    /// Where a text is put, once there is one.
    private(set) var reading: Reading?
    let root: Node?
    let focus: Node?
    private(set) var place: CGRect?

    /// What an app that does not tell it is asked to copy, as a person would.
    enum Copies {
        /// The text too, which is only as the person calls for it.
        case all
        /// The files that are chosen.
        case files
        /// The person did nothing, or is elsewhere: no key is pressed for them.
        case nothing
    }

    /// `window`: the one that is meant where the app says of none that it is in front. `copies` is asked as it comes to that: the
    /// person's keys may be in the card by then.
    init(at app: NSRunningApplication, copies: @autoclosure @MainActor () -> Copies = .all, in window: Node? = nil) async throws(Words) {
        let (id, mute) = (app.processIdentifier, Field.terminal(app))
        let focus: Node?
        do { focus = try await Awake.focus(in: app) } catch { throw .silent }
        let (root, round) = await off {
            let whole = Node(app: id)
            let root = whole.node(kAXFocusedWindowAttribute) ?? whole.node(kAXMainWindowAttribute) ?? focus?.node(kAXWindowAttribute) ?? window
            return (root, Round(focus, in: root, mute: mute))
        }
        (self.root, self.focus) = (root, focus)
        look = Look(window: root.map { String(CFHash($0.raw)) } ?? "", spot: .init(app: .init(app), window: round.window, path: round.path, fields: round.fields))
        look.spot.chosen = .init(text: round.selected.first(Field.most), rows: round.rows.count)
        place = round.frame
        if focus != nil, let field = try? Field(round.focus, of: app) {
            await read(field, writes: !mute && round.path.first?.can.contains("write") == true, app) { copies() == .all }
        } else if Self.finder(app) {
            look.spot.chosen.files = await Self.files(round.rows, copies: copies() != .nothing)
        } else if copies() == .all, Self.saysNothing(round), focus == nil || round.page == nil {
            await copy(from: app, told: focus != nil, mute: mute)
        }
        // A command is put where the caret of a terminal is, and nothing there is put right.
        if mute { reading = Reading(source: .blank(nil), frame: nil) }
        look.text = reading?.source.text ?? ""
        place = await reading?.source.field?.place ?? place
        look.place = (reading?.frame ?? place).map(Look.Place.init)
    }

    /// There is a text there, or something is chosen.
    var hasSomething: Bool {
        let chosen = look.spot.chosen
        return !look.text.isEmpty || !chosen.text.isEmpty || !chosen.files.isEmpty || chosen.rows > 0
    }

    /// What is chosen there, as the app has copied it.
    mutating func takes(_ copied: Reading) {
        guard case let .copied(text) = copied.source else { return }
        reading = copied
        look.text = text
        look.spot.chosen.text = text
        look.spot.chosen.editable = true
    }

    private mutating func read(_ field: Field, writes: Bool, _ app: NSRunningApplication, _ copies: @MainActor () -> Bool) async {
        look.spot.chosen.text = await off { field.selectedText.first(Field.most) }
        look.spot.chosen.editable = writes
        guard writes else { return }
        do {
            reading = try await Reading.at(field, any: true)
        } catch .empty {
            guard copies() else { return reading = Reading(source: .blank(Afar(field: field)), frame: nil) }
            reading = try? await Reading.copied(from: app, field, after: .empty)
            if case let .copied(text) = reading?.source { look.spot.chosen.text = text }
        } catch {}
    }

    /// An app that tells of no control, or of one that says nothing, is asked as a person would.
    private mutating func copy(from app: NSRunningApplication, told: Bool, mute: Bool) async {
        reading = try? await Reading.copied(from: app, nil, after: told ? .none : .asleep)
        guard case let .copied(text) = reading?.source else { return }
        look.spot.chosen.text = text
        look.spot.chosen.editable = !mute
    }

    private static func saysNothing(_ round: Round) -> Bool {
        guard round.selected.isEmpty, round.rows.isEmpty, !round.isSecret else { return false }
        guard let focus = round.focus else { return true }
        return focus.isPlain || [kAXWindowRole, kAXLayoutAreaRole, "AXPage"].contains(focus.role)
    }

    private static func finder(_ app: NSRunningApplication) -> Bool { app.bundleIdentifier == "com.apple.finder" }

    /// The files of these rows; where they do not say, and it `copies`, as the Finder copies them.
    private static func files(_ rows: [Node], copies: Bool) async -> [String] {
        guard !rows.isEmpty else { return [] }
        let told = await off { rows.prefix(200).compactMap(file) }
        return told.isEmpty && copies ? await Paste.shared.copiedFiles() : told
    }

    /// An icon says its file itself, a row by one of its cells.
    nonisolated static func file(of row: Node) -> String? {
        var line = [row]
        for _ in 0 ..< 4 {
            for node in line {
                if let url = node.value(kAXURLAttribute) as? URL, url.isFileURL { return url.path }
            }
            line = line.flatMap { $0.nodes(kAXChildrenAttribute, most: 10) }
        }
        return nil
    }
}

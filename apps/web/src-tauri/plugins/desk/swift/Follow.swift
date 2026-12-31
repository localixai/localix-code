// The window that is worked in, followed: what is done in an app may open another window of it, shut the one there was or bring
// another app, and what is read, pictured and pressed next is then of that one. Where the person goes by themself nobody follows.
import AppKit
import ApplicationServices

/// How the app's windows stood as something was about to be done.
struct Before<Window: Equatable & Sendable>: Sendable {
    /// The one worked in.
    let at: Window
    /// The one with the keys.
    let front: Window?
    let all: [Window]
    /// The person is elsewhere, and what comes in front may be of their doing.
    let quiet: Bool

    /// Where the work goes on, by the window that has the keys `now`; none, where it was. `gone`: the one worked in is shut.
    func next(now: Window?, gone: Bool) -> Window? {
        guard let now, now != at else { return nil }
        if gone { return now }
        return quiet ? (all.contains(now) ? nil : now) : (now == front ? nil : now)
    }
}

/// What stood in front of all as something was about to be done with the person there to see it.
struct Others: Sendable {
    /// The app worked in.
    let app: pid_t
    /// The one that was in front, which may be another: a control is pressed wherever its app stands.
    var front: pid_t?
    let windows: Set<CGWindowID>
    let running: Set<pid_t>
    /// How many keys and clicks there had been, those it was done with too.
    var touches: Int
    /// The person is not at the talk, and what comes in front may be theirs: it is followed where neither a window that stood
    /// before nor a key or a click of theirs tells so.
    var isQuiet = false

    /// The app that has come in front by it: with a window nobody had seen, since the person goes to those there were by
    /// themself, or with no key and no click of anybody's since. The one the work came `from` is known already.
    func next(front: pid_t?, _ shown: [Window], from: pid_t?, touches: Int) -> pid_t? {
        guard let front, front != app, front != getpid() else { return nil }
        if front == from { return front }
        let isUntouched = touches == self.touches
        let isNew = shown.first { $0.owner == front && $0.layer == 0 }.map { !windows.contains($0.id) } == true
        // It stood there all the while.
        if front == self.front, !isNew { return nil }
        if isUntouched, !isQuiet { return front }
        return isNew && (isUntouched || !isQuiet) ? front : nil
    }
}

/// The answer to what changes an app.
@available(macOS 13, *)
struct Done: Encodable, Sendable {
    /// What there is to know beside that it was done, in a sentence.
    var adds: String?
    /// So many keys.
    var pressed: Int?
    /// It has a menu open, which shuts as soon as another window takes the keys.
    var menu = false
    /// Nothing has come of it yet but where the keys go: what it leads to may be on its way, or there is nothing.
    var idle: Bool?
    /// The one that has come in front by it.
    var app: Look.App?
    /// Where the next keys go, after some were pressed.
    var at: Held?

    /// A control as a press on it is asked about.
    struct Held: Encodable, Equatable, Sendable { let role, name: String }
}

/// What was done, and until when a window that comes is of it.
@available(macOS 13, *)
struct Led: Sendable {
    let before: Before<Node>
    let since = ContinuousClock.now
    var until = ContinuousClock.now + .seconds(5)
    /// None, the person is in another app: what comes in front there is theirs.
    var others: Others?
    /// An app takes longer to start than one that runs to open a window.
    var starts = ContinuousClock.now + .seconds(10)

    /// Whether an app in front may have come by it: not one that was opened by its name since, which was `brought` then.
    func isBy(_ brought: ContinuousClock.Instant?) -> Bool { brought.map { $0 < since } ?? true }
}

@available(macOS 13, *)
extension Front {
    /// Something is about to be done in the window: what comes of it is followed.
    func leads(_ seen: Seen, quiet: Bool) async {
        let (app, root) = (Node(app: seen.id), seen.root)
        let before = await off {
            Before(at: root, front: app.node(kAXFocusedWindowAttribute), all: app.nodes(kAXWindowsAttribute, most: 100), quiet: quiet)
        }
        let others = quiet && !seen.app.isActive ? nil : Others(
            app: seen.id, front: NSWorkspace.shared.frontmostApplication?.processIdentifier, windows: Set(await off { Window.shown().map(\.id) }),
            running: Set(NSWorkspace.shared.runningApplications.map(\.processIdentifier)), touches: Paste.touches(), isQuiet: quiet
        )
        led = Led(before: before, others: others)
    }

    /// It is done: the keys and clicks from now on are the person's.
    func led(at touches: Int) { led?.others?.touches = touches }

    /// The answer once something was done in the window of that look.
    /// `wasChosen`: nothing is to come of it.
    func done(_ last: Seen, adds: String? = nil, pressed: Int? = nil, wasChosen: Bool = false) async -> Done {
        guard let app = await came(after: last) else {
            let id = last.id
            let idle = ear(of: id).isIdle && !wasChosen ? true : nil
            return Done(adds: adds, pressed: pressed, menu: await off { Drawn.hasMenu(of: id) }, idle: idle, at: await focus(of: id, pressed))
        }
        let goesOn = from == nil ? "\(app.name) is in front again, and is what is worked in now."
            : "\(app.name) has come in front by it, and is what is worked in now; to go on in \(Look.App(last.app).name), hide it with Meta+H or close its window."
        return Done(adds: [adds, goesOn].compactMap { $0 }.joined(separator: " "), pressed: pressed, app: app)
    }

    /// The control that has the keys, once `pressed`; none, where the app does not say in time.
    private func focus(of app: pid_t, _ pressed: Int?) async -> Done.Held? {
        guard pressed != nil else { return nil }
        return try? await within(Chosen.patience) {
            guard let facts = (try? Field.focus(in: app)).flatMap({ Facts($0) }), let role = Walk.role(of: facts) else { return nil }
            return Done.Held(role: role, name: facts.label)
        }
    }

    /// The app that has come in front by what was done in the window of that look, given the time to; none, it is the same one.
    private func came(after last: Seen) async -> Look.App? {
        await goesOver(last.turn)
        if let others = led?.others {
            // One that is only just starting has no window yet.
            _ = await Paste.until(within: .seconds(3)) {
                let starting = NSWorkspace.shared.runningApplications.contains {
                    $0.activationPolicy == .regular && !others.running.contains($0.processIdentifier) && !$0.isTerminated
                }
                let front = NSWorkspace.shared.frontmostApplication?.processIdentifier
                guard starting || last.app.isHidden || (front != others.app && front != others.front && front != getpid()) else { return true }
                await goesOver(last.turn)
                return seen?.id != last.id
            }
        }
        guard let now = seen, now.turn == last.turn, now.id != last.id else { return nil }
        return .init(now.app)
    }

    /// Goes on in the app that what was done has brought in front, where that may be read. The system's settings are for the person
    /// or the agent to call for by name: more can be done there than in the app they are at.
    private func goesOver(_ turn: Int) async {
        guard let led, let others = led.others, .now < led.starts, let app = NSWorkspace.shared.frontmostApplication else { return }
        let name = app.bundleIdentifier ?? ""
        // The chat comes in front by itself, and drives no window of its own.
        guard app.activationPolicy == .regular, !Field.secret(app), name != Self.settings, !name.hasPrefix(Named.ours) else { return }
        guard led.isBy(Self.brought[app.processIdentifier]) else { return }
        let (id, from, touches) = (app.processIdentifier, from?.id, Paste.touches())
        let root = await off { others.next(front: id, Window.shown(), from: from, touches: touches).flatMap { Node(app: $0).node(kAXFocusedWindowAttribute) } }
        guard let root else { return }
        _ = try? await Awake.focus(in: app)
        await goes(to: root, of: app, turn)
    }

    static let settings = "com.apple.systempreferences"

    /// The window of that look as it is worked in by now.
    func followed(_ turn: Int) async throws(Words) -> Seen {
        guard seen?.turn == turn else { throw .closed }
        await goesOver(turn)
        guard let seen, seen.turn == turn else { throw .closed }
        if let led, .now < led.until {
            let (app, root, before) = (Node(app: seen.id), seen.root, led.before)
            let next = await off { () -> Node? in
                let gone = root.gone
                guard let next = before.next(now: app.node(kAXFocusedWindowAttribute), gone: gone) else { return nil }
                // A question the app opened over the window is told with it.
                return !gone && next.flag(kAXModalAttribute) == true ? nil : next
            }
            if let next { await goes(to: next, turn) }
        }
        // The app that came is left: the one before it is where it was.
        if let from, (try? await self.seen?.stands()) == nil, (try? await from.stands()) != nil { await goes(to: from.root, of: from.app, turn) }
        guard let now = self.seen, now.turn == turn else { throw .closed }
        try await now.stands()
        return now
    }

    /// The picture that was taken is of one of the app's windows: of that one is what is read after it.
    func pictured(_ frame: CGRect, _ turn: Int) async {
        guard let seen, seen.turn == turn else { return }
        let (app, root) = (Node(app: seen.id), seen.root)
        let other = await off { () -> Node? in
            if root.frame.map({ Window.same($0, frame) }) == true { return nil }
            return app.nodes(kAXWindowsAttribute, most: 100).first { $0.frame.map { Window.same($0, frame) } == true }
        }
        if let other { await goes(to: other, turn) }
    }
}

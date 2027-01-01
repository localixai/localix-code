// The app in front, from the text read there to the one put, and the window that is asked about meanwhile (`Ask.swift`):
// what was read is kept here until it is put or left, and nowhere else.
import AppKit

@available(macOS 13, *)
@MainActor
final class Front {
    /// What was read, and where.
    struct Here {
        let source: Source
        let app: NSRunningApplication
        /// The window's title then: another conversation has another.
        let title: String
    }

    private(set) var here: Here?
    /// The window that was looked at, until it is left: it can be asked about after a text is put there too.
    private(set) var seen: Seen?
    /// What was done last, whose window may still come (`Follow.swift`).
    var led: Led?
    /// What was worked in before the app that has come in front by it: gone back to once that one is left.
    var from: Seen?
    /// That app has come, and nobody has read it yet.
    var isUnread = false
    /// The controls of it that an outline has named.
    var refs = Refs("")
    /// The control that was acted on last; none, it was keys or a command, whose own nobody knows.
    var last: Node?
    /// A page that takes long to say its words (`Pressed`).
    var slow: Node?
    /// The form that is being written; none, what was done last was by itself, or the last of one.
    var form: Form?
    /// The last of the questions, one after another.
    var asking: Task<Void, Never>?
    /// A read that is still under way.
    private var reading: Task<Void, Never>?
    /// A look that is under way, or was told of before the app had told of itself.
    private var soon: Soon<Result<Data, Words>>?
    /// The app that is looked at for it; none, that is over.
    private var comes: NSRunningApplication?
    /// What is chosen there, as it copied that while the keys were its own.
    private var ahead: Task<Reading?, Never>?
    /// A person sees nothing come of a key that takes longer than this and a frame or two.
    private static let patience = Duration.milliseconds(150)
    /// A key that was pressed has gone to its app by then.
    private static let pressed = Duration.milliseconds(30)
    /// The window's picture, where the read began one.
    private var picture: Task<Picture, Error>?
    /// Where the last picture that was shown was taken: a place in it can be pressed.
    private(set) var shown: Shown?
    /// What stood in it then.
    private(set) var stood: Stood?
    /// The controls of what the system shows over every app that an outline has named.
    var over = Refs("")
    /// The Dock was brought by the pointer, and is told of in every outline of the system's place until something is done elsewhere.
    var isDockTold = false
    /// Each app that is worked in, heard until its window is left.
    private var ears: [pid_t: Quiet] = [:]
    /// Which text is read: another one, or none, has another, and so has every other window there ever was: what an outline of
    /// one has named is nobody's in the next.
    private var turn = 0
    private static var turns = 0
    /// Each app that was opened by its name (`Go.swift`), whoever asked for it, and when.
    static var brought: [pid_t: ContinuousClock.Instant] = [:]
    /// How often the work went on in another app.
    private var moves = 0
    let clipboard: Paste

    init(clipboard: Paste = .shared) { self.clipboard = clipboard }

    /// Reads the text in front. `told` once: with the text, where it stands and the app's name, or with why there is none.
    func read(_ told: @escaping @MainActor (Result<(String, CGRect?, String), Field.Refusal>) -> Void) {
        forget()
        guard Access.reads, let app = NSWorkspace.shared.frontmostApplication else { return told(.failure(.none)) }
        Field.bePatient()
        reading = Task {
            do throws(Field.Refusal) {
                let read = try await Reading.of(app)
                let title = await off { Field.title(of: app) }
                // It was left meanwhile: nothing of it is kept.
                if Task.isCancelled {
                    read.picture?.cancel()
                    throw .none
                }
                (here, picture) = (Here(source: read.source, app: app, title: title), read.picture)
                told(.success((read.source.text, read.frame, app.localizedName ?? "")))
            } catch {
                told(.failure(error))
            }
        }
    }

    /// Looks where the person is. A text there is kept as one that is read, and the window to be asked about. `quiet`: they have
    /// not asked for it, so nothing is copied for them, and once they are in another app it is `closed`. Who has asked is
    /// answered soon, though the app has not told of itself yet: `again` has the rest.
    func look(quiet: Bool, _ told: @escaping @MainActor (Result<Data, Words>) -> Void) {
        forget()
        guard Access.reads else { return told(.failure(Words("reads"))) }
        takes(copies: quiet ? .nothing : .all, within: quiet ? nil : Self.patience) { () async throws(Words) in (try await Self.inFront(), nil) } told: { [weak self] in
            told(quiet && self?.seen?.app.isActive != true ? .failure(.closed) : $0)
        }
    }

    /// The app the person is in. This very one has nothing to be looked at from its own card: the chat is in it. But the system goes on
    /// naming it for a moment after it was left for an app on another space, as one in full screen is.
    private static func inFront() async throws(Words) -> NSRunningApplication {
        let front = { NSWorkspace.shared.frontmostApplication }
        _ = await Paste.until { front()?.processIdentifier != getpid() }
        guard let app = front() else { throw .silent }
        if Field.secret(app) || app.processIdentifier == getpid() { throw Words("closed") }
        return app
    }

    /// Opens the app that is asked for, and looks there as at one the person is in.
    func go(_ ask: GoAsk, _ told: @escaping @MainActor (Result<Data, Words>) -> Void) {
        forget()
        guard Access.reads else { return told(.failure(Words("the system does not let Localix Code read other apps yet: the person allows it"))) }
        takes(copies: .nothing) { () async throws(Words) in try await self.opened(ask) } told: { told($0) }
    }

    /// Takes the window of the app that `comes`, and what is typed there. Where that takes longer than `time` it is told of early.
    private func takes(
        copies: Looking.Copies, within time: Duration? = nil,
        _ comes: @escaping @MainActor () async throws(Words) -> (app: NSRunningApplication, window: Node?),
        told: @escaping @MainActor (Result<Data, Words>) -> Void
    ) {
        Field.bePatient()
        let (asked, soon, since) = (turn, Soon(told), ContinuousClock.now)
        self.soon = soon
        soon.tells(Task { () -> Result<Data, Words> in
            do throws(Words) {
                let (app, window) = try await comes()
                if asked == turn { self.comes = app }
                // Before that there was nothing to tell of, and it may have taken all of the time.
                if let time { soon.tells(by: since + time) { [self] in await early(asked, copies: copies == .all) } }
                // The card takes the person's keys as it opens: from then on nothing is copied by one. Nor is it twice.
                let once = { @MainActor [self] in copies == .all && (soon.isEarly || ahead != nil) ? Looking.Copies.files : copies }
                var looking = try await Looking(at: app, copies: once(), in: window)
                if asked == turn, !looking.hasSomething, let copied = await ahead?.value { looking.takes(copied) }
                let title = looking.look.spot.window.title
                if asked != turn || Task.isCancelled {
                    looking.reading?.picture?.cancel()
                    throw .closed
                }
                self.comes = nil
                here = looking.reading.map { Here(source: $0.source, app: app, title: title) }
                picture = looking.reading?.picture
                let root = looking.root ?? Node(app: app.processIdentifier)
                seen = Seen(turn: asked, app: app, root: root, focus: looking.focus, place: looking.place)
                refs = Refs("\(asked)")
                return .success(try Self.written(looking.look))
            } catch { return .failure(error) }
        })
    }

    /// What is known of the app that is looked at without a word of its own: its name, and where it stands. None, it is waited for.
    private func early(_ asked: Int, copies: Bool) async -> Result<Data, Words>? {
        // What is chosen in one that tells of nothing is known by a copy alone, which is made while the keys are its own.
        guard asked == turn, let app = comes, !Awake.isMute(app) else { return nil }
        // One that sleeps may be of that kind, and says so only seconds later.
        if copies, Awake.sleeps(app) {
            ahead = Task { try? await Reading.copied(from: app, nil, after: .none) }
            try? await Task.sleep(for: Self.pressed)
        }
        let id = app.processIdentifier
        let place = await off { Window.front(of: id) }
        guard asked == turn, comes != nil, let look = try? Self.written(Look.early(at: app, place)) else { return nil }
        seen = Seen(turn: asked, app: app, root: Node(app: id), focus: nil, place: place)
        return .success(look)
    }

    /// The window has opened by the app's name alone.
    var isEarly: Bool { soon?.isEarly == true }

    /// An app that had not told of itself as the window opened over it has by now, or never does.
    func rested() async { await soon?.settled() }

    /// Looks once more, the person having done something in the app that was looked at: what they have chosen by now. Null, and
    /// the last look stands, where they are in another app, or, but for `any`, there is nothing to take.
    func again(any: Bool, _ told: @escaping @MainActor (Result<Data, Words>) -> Void) {
        guard let last = seen, last.app.isActive else { return told(Self.nothing) }
        Task {
            // The whole of a look that was told of early: nobody has heard it yet.
            if let came = await soon?.rest() {
                guard came == .failure(.silent) else { return told(came) }
                // It never told of itself, and is still no more than its name.
                return told(Result { () throws(Words) in try Self.written(Look.early(at: last.app, last.place)) })
            }
            do throws(Words) {
                let looking = try await Looking(at: last.app, copies: .files)
                // Something else was looked at, read or put meanwhile.
                guard seen?.turn == last.turn, any || looking.hasSomething else { return told(Self.nothing) }
                spend()
                here = looking.reading.map { Here(source: $0.source, app: last.app, title: looking.look.spot.window.title) }
                let root = looking.root ?? last.root
                seen = Seen(turn: turn, app: last.app, root: root, focus: looking.focus, place: looking.place)
                (refs, shown) = (Refs("\(turn)"), nil)
                told(.success(try Self.written(looking.look)))
            } catch {
                told(.failure(error))
            }
        }
    }

    private static let nothing = Result<Data, Words>.success(Data("null".utf8))

    /// Takes the picture of the window it was read in, the one begun with the read first; the field that is written in is outlined.
    func shot(_ told: @escaping @MainActor (Data?) -> Void) {
        guard here != nil || seen != nil, Access.sees else { return told(nil) }
        Task { told(await taken(marked: true)?.data) }
    }

    /// The window that is worked in, as it looks now; `marked`, with its field outlined. None, it was left meanwhile, or cannot be seen.
    func taken(marked: Bool) async -> Picture? {
        let asked = turn
        // What was done may have opened another window, and the one begun with the read is not of it.
        let seen = try? await followed(asked)
        guard asked == turn else { return nil }
        let (begun, field) = (picture, seen?.moved == true || !marked ? nil : here?.source.field)
        picture = nil
        guard let app = seen?.moved == true ? seen?.app : here?.app ?? seen?.app else { return nil }
        let isDesktop = await seen?.isDesktop() == true
        let root = seen?.root
        async let standing = off { isDesktop ? nil : root.map { Stood(in: $0) } }
        var taking = marked ? begun : nil
        if !marked { begun?.cancel() }
        if taking == nil {
            let (place, window) = await (field?.place ?? seen?.place, off { root?.frame })
            taking = isDesktop ? Reading.desktop(of: app, round: place) : Reading.picture(of: app, at: marked ? place : nil, in: window)
        }
        let taken = try? await taking?.value
        let stands = await standing
        guard asked == turn, let taken else { return nil }
        if !isDesktop { await pictured(taken.shown.frame, asked) }
        guard asked == turn else { return nil }
        // Of another window than the one that was walked nothing is known.
        (shown, stood) = (taken.shown, root == self.seen?.root ? stands : nil)
        return taken
    }

    /// Puts the text; what was read is forgotten at once, but not the window that was looked at. `told` why it was copied instead.
    func put(_ text: String, _ how: Placing, _ told: @escaping @MainActor (Untaken?) -> Void) {
        let (here, app) = (here, seen?.app ?? here?.app)
        spend()
        Task {
            do throws(Untaken) {
                if how == .here {
                    guard let app else { throw .nowhere }
                    try await putHere(text, in: app)
                    return told(nil)
                }
                guard let here else { throw .moved }
                // In a terminal the end of a line would run it: the person is to do that.
                guard let text = Field.terminal(here.app) ? text.command : text else { throw .untaken }
                try await toFront(here.app, field: here.source.field != nil)
                let (app, title) = (here.app, Field.letters(of: here.title))
                let putting = Putting(source: here.source, clipboard: clipboard) { await off { Field.letters(of: Field.title(of: app)) } == title }
                if how == .after { try await putting.after(text) } else { try await putting.instead(text) }
                told(nil)
            } catch {
                // It is not put where it was not meant to go: the person has it to paste.
                clipboard.copy(text)
                told(error)
            }
        }
    }

    /// The pointer goes back, and the Dock in.
    func leavesEdge() {
        guard isDockTold else { return }
        isDockTold = false
        Rest.isOver()
    }

    func forget() {
        spend()
        leavesEdge()
        (seen, led, from, isUnread) = (nil, nil, nil, false)
        (refs, over, shown, last, slow) = (Refs(""), Refs("\(turn).over"), nil, nil, nil)
        for ear in ears.values { ear.stop() }
        ears = [:]
    }

    /// The work goes on in another window of the app, whose picture nobody has; or in one of another app, `over`, which is to be
    /// read first and has none of the names there were.
    func goes(to root: Node, of over: NSRunningApplication? = nil, _ turn: Int) async {
        let id = over?.processIdentifier ?? seen?.id ?? 0
        let focus = await off { try? Field.focus(in: id) }
        guard let last = seen, last.turn == turn else { return }
        seen = Seen(turn: turn, app: over ?? last.app, root: root, focus: focus, place: nil, moved: true)
        picture?.cancel()
        (picture, shown) = (nil, nil)
        guard let over, over != last.app else { return }
        moves += 1
        (from, led, isUnread) = (over == from?.app ? nil : last, nil, true)
        refs = Refs("\(turn).\(moves)")
    }

    /// The one who hears that app, from now until the window is left.
    func ear(of app: pid_t) -> Quiet {
        if let ear = ears[app] { return ear }
        let ear = Quiet(to: app)
        ears[app] = ear
        return ear
    }

    /// What was read is nobody's any more, nor what is still being read.
    private func spend() {
        Self.turns += 1
        turn = Self.turns
        reading?.cancel()
        soon?.cancel()
        picture?.cancel()
        (here, reading, picture) = (nil, nil, nil)
        (soon, comes, ahead) = (nil, nil, nil)
    }

    /// The app is in front: the person may be in another by now. It has the `keys` too, but for what the pointer alone does.
    /// `works`: something is typed or pressed there next, and not only looked at.
    func toFront(_ app: NSRunningApplication, field: Bool, keys: Bool = true, works: Bool = true) async throws(Untaken) {
        if keys, await !Paste.until({ !Self.cardHasKeys }) { throw .untaken }
        if app.isActive {
            guard keys else { return }
            // It may be this one, whose window gets no keys by itself as the card goes.
            if NSApp?.isActive == true, NSApp.keyWindow == nil { NSApp.windows.first { $0.isVisible && $0.canBecomeMain }?.makeKey() }
            return
        }
        app.activate()
        // The system heeds that from an app that is in front itself, which ours is not under its window; this from any that may
        // act in others.
        let id = app.processIdentifier
        await off { _ = Node(app: id).set(kAXFrontmostAttribute, kCFBooleanTrue) }
        guard await Paste.until({ app.isActive }) else { throw .away }
        // The app in front, its field has the caret a moment later. One that tells of no field is given that moment.
        if field, await !Paste.until({ (try? await Field(of: app)) != nil }) { throw .away }
        if works { try? await Task.sleep(for: .milliseconds(150)) }
    }

    /// The card is a panel that has the keys without its app being in front: what is pressed would go to it.
    private static var cardHasKeys: Bool { NSApp?.keyWindow?.styleMask.contains(.nonactivatingPanel) == true }
}

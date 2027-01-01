// Every question about the app in front, by its name: `look` first, or `go` for one that is opened, and then what is asked of the
// window it took. They are answered one after another, so that what is read after an act is what the act came to.
import AppKit

@available(macOS 13, *)
extension Front {
    /// `told` once, with the answer in JSON or why there is none.
    func ask(_ what: String, _ args: Data, _ told: @escaping @MainActor (Result<Data, Words>) -> Void) {
        do throws(Words) {
            switch what {
            case "look": return look(quiet: try Self.read(Manner.self, args).quiet == true, told)
            case "go": return go(try Self.read(GoAsk.self, args), told)
            case "again": return again(any: try Self.read(AgainAsk.self, args).any, told)
            // Of no window: what is done in one holds them up as little as they hold that.
            case "terms": return tells(try Self.read(TermsAsk.self, args), told) { ask throws(Words) in try await Tell.terms(ask) }
            case "tell": return tells(try Self.read(TellAsk.self, args), told) { ask throws(Words) in try await Tell.tell(ask) }
            case "runs": return tells(try Self.read(RunsAsk.self, args), told) { ask throws(Words) in Tell.runs(ask) }
            case "hears": return tells(None(), told) { _ throws(Words) in await Access.hears() }
            // It is known before the app has told of anything, and is on the window as it opens.
            case "icon" where isEarly: if let app = seen?.app { return told(.success(try Self.written(try Self.icon(of: app)))) }
            default: break
            }
        } catch { return told(.failure(error)) }
        // Of what is seen now, though its turn may come once another is.
        let (before, turn) = (asking, seen?.turn)
        // Words may be long in coming, and hold up nobody.
        let waits = what == "around" ? try? JSONDecoder().decode(WaitAsk.self, from: args) : nil
        let shuts = what == "shut" ? try? JSONDecoder().decode(ShutAsk.self, from: args) : nil
        let task = Task {
            await before?.value
            await rested()
            do throws(Words) {
                guard let turn else { throw .closed }
                // Before it is known which window it is of: what is waited for may bring another.
                await rests(before: what, args)
                let seen = try await followed(turn)
                if let waits { return told(.success(try Self.written(try await wait(waits, in: seen)))) }
                if let shuts {
                    await shut(shuts, in: seen)
                    return told(.success(try Self.written(None())))
                }
                let since = Self.reads.contains(what) ? ear(of: seen.id).told : nil
                let answer = try await answer(what, args, seen)
                guard self.seen?.turn == seen.turn else { throw .closed }
                if since != nil || Self.acts.contains(what) { ear(of: seen.id).answers(since: since) }
                told(.success(answer))
            } catch {
                told(.failure(error))
            }
        }
        if waits == nil, shuts == nil { asking = task }
    }

    /// A command to an app, or what commands it takes.
    private func tells<A: Sendable>(
        _ ask: A, _ told: @escaping @MainActor (Result<Data, Words>) -> Void, _ work: @escaping @Sendable (A) async throws(Words) -> some Encodable
    ) {
        Task {
            do throws(Words) { told(.success(try Self.written(try await work(ask)))) } catch { told(.failure(error)) }
        }
    }

    private struct None: Codable {}
    /// `quiet`: the person is elsewhere, and is not to notice. `agent`: it is an agent's question, and not the person's own.
    private struct Manner: Decodable { var quiet: Bool?; var agent: Bool? }
    /// What reads a window, what does something in it, and what tells of it beside.
    private static let reads: Set = ["outline", "around", "picture"]
    private static let acts: Set = ["act", "keys", "press-command"]
    private static let looks = reads.union(acts).union(["scroll", "seek", "chosen", "commands"])
    private struct AgainAsk: Decodable { let any: Bool }
    private struct PictureAsk: Decodable { var place: Where? }
    /// `whole`: from the top of the window to its end, wherever the person is in it.
    private struct AroundAsk: Decodable { var most: Int?; var whole: Bool? }

    private func answer(_ what: String, _ args: Data, _ seen: Seen) async throws(Words) -> Data {
        let (id, root, focus, mute) = (seen.id, seen.root, seen.focus, Field.terminal(seen.app))
        let manner = try Self.read(Manner.self, args)
        let quiet = manner.quiet == true
        if manner.agent == true, Self.looks.contains(what) {
            let app = seen.app.bundleIdentifier
            if await off({ Own.isShown(in: root, of: app) }) { throw Own.words }
        }
        switch what {
        case "front":
            await off { _ = root.perform(kAXRaiseAction) }
            guard self.seen?.turn == seen.turn else { throw .closed }
            try await comes(seen.app, works: false)
            return try Self.written(None())
        // As it is now, and nothing that is kept of it changes: what an outline has named stands.
        case "where": return try Self.written(try await Looking(at: seen.app, copies: .nothing).look)
        case "icon": return try Self.written(try Self.icon(of: seen.app))
        case "around":
            let ask = try Self.read(AroundAsk.self, args)
            let (most, app) = (min(200_000, max(0, ask.most ?? 12000)), seen.app.bundleIdentifier)
            return try Self.written(await off {
                guard ask.whole == true else { return Around(focus, in: root, mute: mute, most: most) }
                // All of a browser's window is its page: what stands round that is the browser's own, and the same each time.
                return Around(nil, in: Own.isBrowser(app) ? Round.page(in: root) ?? root : root, mute: mute, most: most)
            })
        case "outline":
            // It is heard from the first look on: by the first act it is known what makes a noise by itself.
            _ = ear(of: id)
            return try Self.written(try await outline(try Self.read(Outline.Ask.self, args), seen, mute))
        case "act":
            let ask = try Self.read(ActAsk.self, args)
            if ask.place == .system { return try Self.written(Done(adds: try await overAll(ask, seen, quiet))) }
            let node = ask.ref.flatMap { try? refs.node($0, ask.epoch) }
            let pressed = ActAsk.presses.contains(ask.op) ? await pressed(node) : nil
            let (form, whole) = formed(ask)
            var adds = try await worked(seen, quiet, until: form == nil ? ask.until : .written, shows: pressed) { hand throws(Words) in
                var hand = hand
                (hand.form, hand.named) = (form, ask.named)
                return try await self.act(ask, hand, seen)
            }
            if let whole, let said = try await hand(seen, quiet: quiet).looks(at: whole) { adds = [adds, said].compactMap(\.self).joined(separator: " ") }
            last = node
            if ActAsk.presses.contains(ask.op) { ear(of: id).leads(inPage: pressed?.inPage ?? true) }
            return try Self.written(await done(seen, adds: adds, wasChosen: pressed?.isChosen == true))
        case "keys":
            let ask = try Self.read(KeysAsk.self, args)
            if ask.place == .system { return try Self.written(Done(pressed: try await overAll(ask, seen))) }
            let focused = await pressed(nil, in: id)
            let pressed = try await worked(seen, quiet, until: .begun, shows: focused) { hand throws(Words) in try await self.press(ask, hand, seen) }
            last = nil
            ear(of: id).leads(inPage: focused?.inPage ?? true)
            return try Self.written(await done(seen, pressed: pressed))
        case "scroll":
            let ask = try Self.read(ScrollAsk.self, args)
            let node = try ask.ref.map { ref throws(Words) in try refs.node(ref, ask.epoch) }
            guard let pane = await off({ Pane(round: node ?? focus, in: root) }) else { throw Words("nothing scrolls here") }
            guard ask.to == "view" else { return try Self.written(try await pane.scroll(ask.to, by: hand(seen, quiet: quiet))) }
            guard let node else { throw Words("to bring a control into view, its ref is needed") }
            return try Self.written(try await pane.show(node, by: hand(seen, quiet: quiet)))
        case "seek": return try Self.written(try await seek(try Self.read(SeekAsk.self, args), in: seen, by: hand(seen, quiet: quiet)))
        case "chosen": return try Self.written(await chosen(seen))
        case "picture":
            if try Self.read(PictureAsk.self, args).place == .system { return try Self.written(try await picture(of: Bar.owners())) }
            guard Access.sees else { throw Words("sees") }
            guard let taken = await taken(marked: false) else { throw Words("unseen") }
            return try Self.written(Pictured(taken))
        case "commands":
            let path = try Self.read(CommandsAsk.self, args).path
            let came = await off { () -> Result<Commands, Words> in
                do throws(Words) {
                    let app = Node(app: id)
                    guard let path else { return .success(try Commands(of: app)) }
                    return .success(try Commands(of: app, along: path))
                } catch { return .failure(error) }
            }
            return try Self.written(try came.get())
        case "press-command":
            let path = try Self.read(CommandAsk.self, args).path
            let focused = await pressed(nil, in: id)
            try await worked(seen, quiet, until: .begun, shows: focused) { hand throws(Words) in
                // An app hears of its own menu wherever it is.
                if !quiet { try await hand.front() }
                let why = await off { () -> Words? in
                    do throws(Words) { try Commands.press(path, in: Node(app: id)) } catch { return error }
                    return nil
                }
                if let why { throw why }
            }
            last = nil
            ear(of: id).leads(inPage: focused?.inPage ?? true)
            return try Self.written(await done(seen))
        default: throw Words("there is no such question: \(what.first(40))")
        }
    }

    /// How `node`, or what has the keys in the app, stands before it is pressed.
    private func pressed(_ node: Node?, in app: pid_t = 0) async -> Pressed? {
        let slow = slow
        let now = await off { node.map { Pressed($0, slow: slow) } ?? (app == 0 ? nil : Pressed(in: app, slow: slow)) }
        self.slow = now?.slow ?? slow
        return now
    }

    private func outline(_ ask: Outline.Ask, _ seen: Seen, _ mute: Bool) async throws(Words) -> Outline {
        let owners = ask.place == .system ? Bar.owners() : nil
        // What the picture shows is known by where the window stood then.
        var point: CGPoint?
        if owners == nil, let at = ask.at { point = try await self.point(at) }
        let (known, dock, root, app) = (owners == nil ? refs : over, isDockTold, seen.root, (node: Node(app: seen.id), id: seen.app.bundleIdentifier ?? ""))
        let (came, after) = await off { [point] () -> (Result<Outline, Words>, Refs) in
            var refs = known
            do throws(Words) {
                if let owners { return (.success(Outline(of: owners, ask, dock: dock, &refs)), refs) }
                if let point { return (.success(try Outline(at: point, in: root, app, mute: mute, &refs)), refs) }
                return (.success(try Outline(of: root, app, ask, mute: mute, &refs)), refs)
            } catch { return (.failure(error), refs) }
        }
        var told = try came.get()
        if self.seen?.turn == seen.turn { if owners == nil { refs = after } else { over = after } }
        if owners == nil {
            told.app = .init(seen.app)
            isUnread = false
        }
        return told
    }

    /// Where on the screen a place of the last picture is.
    private func point(_ at: At) async throws(Words) -> CGPoint {
        guard let shown else { throw Shown.none }
        let point = try shown.point(at, now: await off { Window.frame(of: shown.window) })
        guard let (stood, id) = stood.map({ ($0, seen?.id ?? 0) }) else { return point }
        let came = await off { () -> Result<Void, Words> in
            do throws(Words) { return .success(try stood.check(point, in: id)) } catch { return .failure(error) }
        }
        try came.get()
        return point
    }

    /// Does what changes the app, and goes on in the window that it brings.
    private func worked<T: Sendable>(
        _ seen: Seen, _ quiet: Bool, until: Quiet.Until, shows: Pressed? = nil,
        _ work: @MainActor (Hand) async throws(Words) -> T
    ) async throws(Words) -> T {
        leavesEdge()
        // What was meant for the app before is not done in this one.
        if isUnread { throw Words("moved: \(Look.App(seen.app).name) has come in front, and is what is worked in now: read it first") }
        await leads(seen, quiet: quiet)
        return try await settled(seen.id, hand(seen, quiet: quiet), until: until, shows: shows) { hand throws(Words) in
            let came = try await work(hand)
            led(at: Paste.touches())
            return came
        }
    }

    /// Does what changes an app, and waits until it is done with that.
    func settled<T: Sendable>(
        _ app: pid_t, _ hand: Hand, until: Quiet.Until = .still, shows: Pressed? = nil,
        _ work: @MainActor (Hand) async throws(Words) -> T
    ) async throws(Words) -> T {
        let ear = ear(of: app)
        await ear.begins()
        defer { ear.ends() }
        let came = try await work(hand)
        await ear.settled(until, shows: shows)
        return came
    }

    /// The form that an act writes a field of; or, where it is the last of one, that whole form, which is then looked at.
    private func formed(_ ask: ActAsk) -> (writes: Form?, whole: Form?) {
        // What is pressed next has nothing to do with it.
        guard ActAsk.writes.contains(ask.op) else {
            form = nil
            return (nil, nil)
        }
        let open = form?.isOver == false ? form : nil
        form = ask.more == true ? open ?? Form() : nil
        return form == nil ? (nil, open) : (form, nil)
    }

    private func act(_ ask: ActAsk, _ hand: Hand, _ seen: Seen) async throws(Words) -> String? {
        if let at = ask.at {
            try await press(ask.op, at, hand, seen)
            return nil
        }
        guard let ref = ask.ref else {
            guard ask.op == "insert" else { throw Words("to \(ask.op.first(20)) a control, its ref is needed") }
            return try await hand.insert(ask.value ?? "")
        }
        if seen.app.bundleIdentifier == Self.settings, ask.op != "hover" {
            let (node, window) = (try refs.node(ref, ask.epoch), seen.root)
            if await off({ Theirs.isSet(node, in: window) }) { throw Theirs.words }
        }
        return try await act(ask, on: ref, of: refs, hand)
    }

    func act(_ ask: ActAsk, on ref: String, of refs: Refs, _ hand: Hand) async throws(Words) -> String? {
        let node = try refs.node(ref, ask.epoch)
        // It may be named of another outline than the one it is dragged from.
        let to = ask.op == "drag" ? try refs.node(ask.value ?? "", nil) : nil
        if await off({ node.gone }) { throw Words("stale: the control is gone") }
        if await off({ Own.isIn(node) }) { throw Own.words }
        return try await hand.act(ask.op, on: node, to: to, ask.value ?? "", asked: ask.asked == true)
    }

    /// Presses where no control stands. The person has said yes to that alone: one that has come there since is not pressed.
    private func press(_ op: String, _ at: At, _ hand: Hand, _ seen: Seen) async throws(Words) {
        try await hand.front()
        let point = try await point(at)
        let (root, app) = (seen.root, Node(app: seen.id))
        let found = await off { () -> Result<Element?, Words> in
            var refs = Refs("")
            do throws(Words) { return .success(try Outline.control(at: point, in: root, app, mute: true, &refs)) } catch { return .failure(error) }
        }
        guard try found.get() == nil else { throw Words("stale: a control has come there: name the place again") }
        try await hand.press(op, at: point)
    }

    private func press(_ ask: KeysAsk, _ hand: Hand, _ seen: Seen) async throws(Words) -> Int {
        let (chords, id) = (try ask.chords(), seen.id)
        try await hand.front()
        let focus = await off { try? Field.focus(in: id) }
        if let focus, await off({ Own.isIn(focus) }) { throw Own.words }
        let isSecret = await off { focus.flatMap { Facts($0) }?.isSecret == true }
        if isSecret, chords.contains(where: \.types) { throw Words("it holds a secret: the person types that themself") }
        let (wait, end) = (Duration.milliseconds(min(2000, max(0, ask.delay ?? 60))), ContinuousClock.now + KeysAsk.time)
        let (isSettings, window) = (seen.app.bundleIdentifier == Self.settings, seen.root)
        var pressed = 0
        // The person may leave while they are pressed, and no more of them is then.
        for chord in chords where .now < end && self.seen?.turn == seen.turn {
            // The keys before may have led to such a page, or to the switch on it.
            if isSettings, chord.sets, await off({ Theirs.isOpen(in: window) }) { throw Theirs.words }
            chord.press(in: id)
            pressed += 1
            if pressed < chords.count { try? await Task.sleep(for: wait) }
        }
        return pressed
    }

    private func hand(_ seen: Seen, quiet: Bool) -> Hand {
        let behind: @MainActor @Sendable () async -> Bool = { if quiet { await !seen.isInFront() } else { false } }
        let front = { @MainActor @Sendable [weak self] (keys: Bool) async throws(Words) in
            guard let self, self.seen?.turn == seen.turn else { throw .closed }
            if await behind() {
                throw Words("the person is in another window, and this can only be done with \(seen.app.localizedName ?? "the app") in front: do what can be done without it, then stop and say what is left")
            }
            try await self.comes(seen.app, keys: keys)
        }
        return Hand(app: seen.id, clipboard: clipboard, behind: behind, front: { () async throws(Words) in try await front(true) },
                    inSight: { () async throws(Words) in try await front(false) }, rests: { [weak self] in await self?.ear(of: seen.id).settled(.taken) })
    }

    static func read<T: Decodable>(_ type: T.Type, _ args: Data) throws(Words) -> T {
        do { return try JSONDecoder().decode(type, from: args) } catch { throw Words("the question is not as it is asked: \(why(error))") }
    }

    /// What is wrong with a question, without what was in it.
    private static func why(_ error: Error) -> String {
        switch error {
        case let DecodingError.keyNotFound(key, _): "it has no `\(key.stringValue)`"
        case let DecodingError.typeMismatch(_, at), let DecodingError.valueNotFound(_, at):
            "`\(at.codingPath.map(\.stringValue).joined(separator: "."))` is of another kind"
        default: "it cannot be read"
        }
    }

    /// The app's own picture, as an address a page can show: twice the points it is drawn at.
    private static func icon(of app: NSRunningApplication) throws(Words) -> String {
        let side = 40
        let bits = NSBitmapImageRep(
            bitmapDataPlanes: nil, pixelsWide: side, pixelsHigh: side, bitsPerSample: 8, samplesPerPixel: 4,
            hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0
        )
        guard let icon = app.icon, let bits, let context = NSGraphicsContext(bitmapImageRep: bits) else { throw Words("the app has no picture") }
        NSGraphicsContext.saveGraphicsState()
        NSGraphicsContext.current = context
        icon.draw(in: NSRect(x: 0, y: 0, width: side, height: side))
        NSGraphicsContext.restoreGraphicsState()
        guard let png = bits.representation(using: .png, properties: [:]) else { throw Words("the app has no picture") }
        return "data:image/png;base64,\(png.base64EncodedString())"
    }

    static func written(_ answer: some Encodable) throws(Words) -> Data {
        do { return try JSONEncoder().encode(answer) } catch { throw Words("the answer cannot be written") }
    }
}

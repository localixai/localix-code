// Words that are waited for: looked for at once, and again as the app tells that something in it has changed. What a person
// would see counts: a control's name, what is set in it, and what the window says, in any case.
import ApplicationServices
import Foundation

/// The question `around` with words that are waited for, for at most `within` milliseconds; with no words, any change is.
struct WaitAsk: Decodable, Sendable {
    let waits: String
    var within: Double?
    var place: Where?
}

/// The question `shut`: until the app has no menu open, and one that still is after `within` milliseconds is shut.
struct ShutAsk: Decodable, Sendable { let within: Int }

/// Its answer: whether they are there, and after how long.
struct Waited: Encodable, Equatable, Sendable {
    let shown: Bool
    let ms: Int
}

struct Wanted: Sendable {
    private let words: String

    init(_ words: String) { self.words = Self.plain(words) }

    private static func plain(_ text: String) -> String { text.tidy.lowercased() }

    func isIn(_ text: String?) -> Bool { !words.isEmpty && text.map { Self.plain($0).contains(words) } == true }

    func isSaid(by item: Item) -> Bool { isIn(item.name) || isIn(item.value) }

    /// In one of them, or in the words that several of them say together.
    func isSaid(in items: [Item]) -> Bool { items.contains { isSaid(by: $0) || isIn($0.words) || isSaid(in: $0.kids) } }
}

@available(macOS 13, *)
extension Front {
    private static let longest = 15_000
    /// Looked again after so long though nothing was told: not every app tells of all.
    private static let anyway = Duration.milliseconds(500)
    /// An app that changes on and on is not asked without a pause.
    private static let pause = Duration.milliseconds(100)

    /// What is asked next may need more of what was done before than the next press does: all of it, to be read or seen; that the keys,
    /// the selection and the lists are where they come to; and for the same control again, whether it stands there still by itself or
    /// only until another page has come. After keys and commands anything may.
    func rests(before what: String, _ args: Data) async {
        guard let id = seen?.id else { return }
        let (ear, asked) = (ear(of: id), JSONDecoder())
        switch what {
        case "around" where (try? asked.decode(WaitAsk.self, from: args)) == nil: await ear.rested()
        case "picture": await ear.rested()
        case "outline":
            guard let ask = try? asked.decode(Outline.Ask.self, from: args), ask.at == nil else { return }
            // A name is looked for again where it is not there yet; what is read whole is what the agent goes by.
            if ask.named == nil { await ear.rested() } else if last == nil { await ear.stills() }
        case "act":
            guard let ask = try? asked.decode(ActAsk.self, from: args), ask.place != .system else { return }
            let node = ask.op == "drag" ? nil : ask.ref.flatMap { try? refs.node($0, ask.epoch) }
            if last == nil || node == nil || node == last { await ear.stills() }
        case "keys", "scroll", "seek", "chosen", "commands", "press-command": await ear.stills()
        default: break
        }
    }

    /// It holds up no other question: the person may ask for something else meanwhile.
    func wait(_ ask: WaitAsk, in seen: Seen) async throws(Words) -> Waited {
        let (from, wanted) = (ContinuousClock.now, Wanted(ask.waits))
        let most = Duration.milliseconds(min(Self.longest, max(0, Int((ask.within ?? 10_000).rounded(.up)))))
        let ear = ear(of: seen.id)
        if ask.waits.isEmpty {
            let told = ear.told
            await ear.changes(since: told, within: most)
            return Waited(shown: ear.told != told, ms: Int(from.duration(to: .now) / .milliseconds(1)))
        }
        while true {
            let seen = try await followed(seen.turn)
            let (told, look) = (ear.told, ContinuousClock.now)
            let isThere = await says(wanted, seen, ask.place ?? .app)
            let (now, passed) = (ContinuousClock.now, from.duration(to: .now))
            if isThere || passed >= most { return Waited(shown: isThere, ms: Int(passed / .milliseconds(1))) }
            // As long as a look took is left between two.
            let left = most - passed
            try? await Task.sleep(for: min(left, max(Self.pause, look.duration(to: now))))
            await ear.changes(since: told, within: min(left, Self.anyway))
        }
    }

    /// It holds up no other question either: what is picked in the menu shuts it.
    func shut(_ ask: ShutAsk, in seen: Seen) async {
        let (id, ear) = (seen.id, ear(of: seen.id))
        let isOpen: @Sendable () async -> Bool = { await off { Drawn.hasMenu(of: id) } }
        let end = ContinuousClock.now + .milliseconds(min(Self.longest, max(0, ask.within)))
        while self.seen?.turn == seen.turn, await isOpen() {
            let (told, left) = (ear.told, ContinuousClock.now.duration(to: end))
            if left > .zero {
                await ear.changes(since: told, within: min(left, Self.anyway))
                continue
            }
            // Pressed with none open it would shut something else. One of a page shuts as another window takes the keys.
            guard await off({ Window.hasMenu(of: id) }) else { return }
            Chord("Escape")?.press(in: id)
            _ = await Paste.until(within: Self.anyway) { await !isOpen() }
            return
        }
    }

    private func says(_ wanted: Wanted, _ seen: Seen, _ place: Where) async -> Bool {
        let (root, focus, app, mute) = (seen.root, seen.focus, Node(app: seen.id), Field.terminal(seen.app))
        if place == .system {
            let owners = Bar.owners()
            return await off {
                var refs = Refs("")
                return wanted.isSaid(in: Bar(owners, &refs).items)
            }
        }
        return await off {
            // What is in sight first: a long list may take all the time there is, and the words stand after it.
            for all in [false, true] {
                var walk = Walk(Refs(""), all: all, mute: mute, most: .max, wanted: wanted)
                walk.whole(root, of: app)
                if walk.found || wanted.isSaid(in: walk.items) { return true }
                // No list has more than it told: another walk would tell the same.
                if !walk.isCut { break }
            }
            // A terminal's text is told of the place alone.
            guard mute else { return false }
            let around = Around(focus, in: root, mute: true, most: 12_000)
            return wanted.isIn(around.before) || wanted.isIn(around.after)
        }
    }
}

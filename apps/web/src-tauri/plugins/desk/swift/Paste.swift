// Puts a text in place of what is selected the way a person does, by Command-V: every app takes it,
// keeps the look around it and undoes it by Command-Z. What was copied before comes back after, however slow
// the other app is and however many texts are put at once.
import AppKit
import Carbon.HIToolbox

@available(macOS 13, *)
@MainActor
final class Paste {
    static let shared = Paste()

    /// Marks that clipboard managers read: ours is not to be kept.
    private static let passing = ["org.nspasteboard.TransientType", "org.nspasteboard.ConcealedType"]
    /// Between two looks at what another app has done, which tells nobody.
    private static let step = Duration.milliseconds(20)
    /// Once it has read a text, an app shows it in its field by then, or will not.
    private static let taking = Duration.seconds(1)
    /// A slow app may take so long to read the clipboard, or to write what was asked of it a while ago.
    private static let late = Duration.seconds(4)
    /// How long an app has to copy what is selected, and one that says its field is empty.
    static let copying = Duration.milliseconds(400)
    static let glance = Duration.milliseconds(150)

    /// What is pressed for the person.
    enum Key {
        case copy, paste
        /// The arrows, which take a caret to that end of what is selected.
        case left, right
    }

    private let board: NSPasteboard
    private let press: @MainActor (Key) -> Void
    /// How many keys and clicks there were, our own too.
    private let touches: @MainActor () -> Int
    /// What the person had copied, while the clipboard as of `count` is of our doing.
    private var held: (items: [NSPasteboardItem], count: Int)?
    /// Gives it back once an app has copied too late.
    private var returning: Task<Void, Never>?
    /// What was put is still to be read.
    private var unread = false
    /// The last of those that use the clipboard, one after another.
    private var last: Task<Void, Never>?

    init(
        on board: NSPasteboard = .general, press: @escaping @MainActor (Key) -> Void = Paste.press,
        touches: @escaping @MainActor () -> Int = Paste.touches
    ) { (self.board, self.press, self.touches) = (board, press, touches) }

    /// What is known of a text that was put.
    enum Taken {
        /// It stands in the field.
        case seen
        /// The app has read it, and nobody saw it land.
        case read
        /// The app never read it, or something else was copied before it could.
        case no
    }

    /// Pastes the text. `landed` says that it stands in the field, and is asked only once the text was read: an app that
    /// waits for the text answers no question about its field, and we could not give it the text while we ask one.
    func put(_ text: String, landed: @escaping @MainActor () async -> Bool) async -> Taken {
        await inTurn { [self] in
            let (before, ours) = (kept(), Ours(text))
            let item = NSPasteboardItem()
            item.setDataProvider(ours, forTypes: [.string])
            for kind in Self.passing { item.setData(Data(), forType: .init(kind)) }
            fill([item])
            let count = board.changeCount
            (held, unread) = ((before, count), true)
            press(.paste)
            // Given back before it was read, the app would paste what was there before.
            _ = await Self.until(within: Self.late) { [board] in ours.read || board.changeCount != count }
            unread = false
            defer { giveBack() }
            guard ours.read else { return .no }
            // The other app tells nobody that it took the text: its field is looked at.
            return await Self.until(landed) ? .seen : .read
        }
    }

    /// What is selected, as the app copies it: for one that tells nothing of its fields.
    func copied(within time: Duration = Paste.copying) async -> String? {
        let text = await taken(within: time) { board in
            let file = board.availableType(from: [.fileURL]) != nil
            return file ? nil : board.string(forType: .string)
        }
        // With nothing selected an editor copies the line of the caret, its end too.
        if let text, text.hasSuffix("\n"), !text.dropLast().contains("\n") { return nil }
        return text
    }

    /// The files that are selected, by their paths.
    func copiedFiles() async -> [String] {
        await taken(within: Paste.copying) { board in
            let all = board.readObjects(forClasses: [NSURL.self], options: [.urlReadingFileURLsOnly: true]) as? [NSURL]
            return all?.compactMap { $0.filePathURL?.path }
        } ?? []
    }

    /// What `read` finds on the clipboard once the app has copied; what was there before comes back.
    private func taken<T: Sendable>(within time: Duration, _ read: @escaping @MainActor (NSPasteboard) -> T?) async -> T? {
        await inTurn { [self] in
            // The system counts our own key too, a moment after it was made: with that there is one more, and any other is
            // the person's.
            let (before, count, own) = (kept(), board.changeCount, touches() + 1)
            press(.copy)
            guard await Self.until(within: time, { [board] in board.changeCount != count }) else {
                returning = Task { [self] in await giveBackLate(before, count, own) }
                return nil
            }
            let came = read(board)
            // The person copies too: what came may be theirs.
            if touches() <= own { fill(before) }
            return came
        }
    }

    /// The app may still copy what it was asked to. Nobody tells whose a copy is: after a key or a click, wherever it was,
    /// it may be the person's, and is left alone.
    private func giveBackLate(_ before: [NSPasteboardItem], _ count: Int, _ own: Int) async {
        let copied = await Self.until(within: Self.late) { board.changeCount != count || touches() > own }
        guard copied, !Task.isCancelled, touches() <= own else { return }
        held = (before, count + 1)
        giveBack()
    }

    /// The person has the text to paste; once a slow app has read what was put for it, which this is not.
    func copy(_ text: String) {
        guard unread else {
            returning?.cancel()
            board.clearContents()
            board.setString(text, forType: .string)
            return
        }
        Task { [last] in
            await last?.value
            copy(text)
        }
    }

    private func inTurn<T: Sendable>(_ work: @escaping @MainActor () async -> T) async -> T {
        let before = last
        let now = Task {
            await before?.value
            returning?.cancel()
            return await work()
        }
        last = Task { _ = await now.value }
        return await now.value
    }

    /// What was copied before comes back, unless something newer was copied meanwhile.
    private func giveBack() {
        if let held, held.count == board.changeCount { fill(held.items) }
        held = nil
    }

    private func fill(_ items: [NSPasteboardItem]) {
        board.clearContents()
        board.writeObjects(items)
    }

    /// The person's own items, to be put back: those on the clipboard die with it.
    private func kept() -> [NSPasteboardItem] {
        if let held, held.count == board.changeCount { return held.items }
        return (board.pasteboardItems ?? []).map(Self.copy)
    }

    /// Looks again and again for so long.
    static func until(within: Duration = taking, _ done: @MainActor () async -> Bool) async -> Bool {
        let end = ContinuousClock.now + within
        while .now < end, !Task.isCancelled {
            if await done() { return true }
            try? await Task.sleep(for: step)
        }
        return await done()
    }

    /// The caret goes behind what is selected in an app that tells nothing of its fields; before it, where the letters run
    /// from the right.
    func goBehind(_ text: String) async {
        await inTurn { [press] in press(text.runsFromTheRight ? .left : .right) }
    }

    /// The key as if by itself, whatever the person still holds.
    private static func press(_ key: Key) {
        let (code, held): (Int, CGEventFlags) = switch key {
        case .copy: (kVK_ANSI_C, .maskCommand)
        case .paste: (kVK_ANSI_V, .maskCommand)
        case .left: (kVK_LeftArrow, [])
        case .right: (kVK_RightArrow, [])
        }
        let source = CGEventSource(stateID: .privateState)
        for down in [true, false] {
            let event = CGEvent(keyboardEventSource: source, virtualKey: CGKeyCode(code), keyDown: down)
            event?.flags = held
            event?.post(tap: .cghidEventTap)
        }
    }

    /// The system counts them as they are made, those of a program too, and a program's a millisecond or so after.
    static func touches() -> Int {
        [CGEventType.keyDown, .leftMouseDown, .rightMouseDown, .otherMouseDown]
            .reduce(0) { $0 + Int(CGEventSource.counterForEventType(.combinedSessionState, eventType: $1)) }
    }

    private static func copy(_ item: NSPasteboardItem) -> NSPasteboardItem {
        let out = NSPasteboardItem()
        for type in item.types {
            if let data = item.data(forType: type) { out.setData(data, forType: type) }
        }
        return out
    }
}

/// A text of ours on the clipboard, which knows whether it was read: the system asks for it then.
private final class Ours: NSObject, NSPasteboardItemDataProvider, @unchecked Sendable {
    private let text: String
    /// Written and read on the main thread, where the system asks.
    private(set) var read = false

    init(_ text: String) { self.text = text }

    func pasteboard(_: NSPasteboard?, item: NSPasteboardItem, provideDataForType type: NSPasteboard.PasteboardType) {
        read = true
        item.setString(text, forType: type)
    }
}

private extension String {
    /// Its last letter is of a script written from the right, as Hebrew and Arabic are.
    var runsFromTheRight: Bool {
        let last = unicodeScalars.last { $0.properties.isAlphabetic }
        return last.map { (0x0590 ... 0x08FF).contains($0.value) || (0xFB1D ... 0xFEFC).contains($0.value) } ?? false
    }
}

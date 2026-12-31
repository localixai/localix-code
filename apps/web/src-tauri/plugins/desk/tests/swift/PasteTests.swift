// What was copied before comes back, whatever the other app does and when. On a clipboard of the test's own.
import AppKit
import Testing
@testable import LocalixDesk

@MainActor
struct PasteTests {
    private let board: NSPasteboard = {
        let board = NSPasteboard.withUniqueName()
        board.clearContents()
        board.setString("the person's", forType: .string)
        return board
    }()

    private var there: String? { board.string(forType: .string) }

    /// What was done outside of the clipboard's own doing.
    @MainActor private final class Hand {
        var touches = 0
        var copied = false
    }

    /// The clipboard as the system has it: a key that we make is counted with the person's, a moment after it was made.
    private func paste(_ hand: Hand, press: @escaping @MainActor (Paste.Key) -> Void = { _ in }) -> Paste {
        Paste(on: board, press: { key in
            Task { @MainActor in
                try? await Task.sleep(for: .milliseconds(1))
                hand.touches += 1
            }
            press(key)
        }, touches: { hand.touches })
    }

    @Test func whatIsCopiedForAQuestionGoesAndThePersonsOwnComesBack() async {
        let paste = paste(Hand(), press: app(after: .milliseconds(30)) {
            board.clearContents()
            board.setString("selected", forType: .string)
        })
        #expect(await paste.copied() == "selected")
        #expect(there == "the person's")
    }

    /// An app that does `act` at a key, so long after it.
    private func app(after wait: Duration, _ act: @escaping @MainActor () -> Void) -> @MainActor (Paste.Key) -> Void {
        { _ in
            Task { @MainActor in
                try? await Task.sleep(for: wait)
                act()
            }
        }
    }

    @Test func whatAnAppCopiesTooLateIsGivenBack() async {
        let hand = Hand()
        let paste = paste(hand, press: app(after: .milliseconds(500)) {
            board.clearContents()
            board.setString("selected", forType: .string)
            hand.copied = true
        })
        #expect(await paste.copied(within: .milliseconds(100)) == nil)
        #expect(await Paste.until(within: .seconds(3)) { hand.copied })
        #expect(await Paste.until { there == "the person's" })
    }

    /// Nothing was selected, so the app copied nothing; the person copies something a moment after.
    @Test func whatThePersonCopiesAfterAKeyIsTheirs() async {
        let hand = Hand()
        let paste = paste(hand)
        #expect(await paste.copied(within: Paste.glance) == nil)
        try? await Task.sleep(for: .milliseconds(300))
        hand.touches += 1
        board.clearContents()
        board.setString("copied by hand", forType: .string)
        try? await Task.sleep(for: .milliseconds(300))
        #expect(there == "copied by hand")
    }

    @Test func whatThePersonCopiesWhileTheAppIsAskedIsTheirs() async {
        let hand = Hand()
        let paste = paste(hand, press: app(after: .milliseconds(5)) {
            hand.touches += 1
            board.clearContents()
            board.setString("copied by hand", forType: .string)
        })
        _ = await paste.copied()
        #expect(there == "copied by hand")
    }

    /// The key may have come before anybody began to wait for a late copy.
    @Test func aKeyWhileTheAppIsAskedCountsToo() async {
        let hand = Hand()
        let paste = paste(hand, press: app(after: .milliseconds(5)) { hand.touches += 1 })
        #expect(await paste.copied(within: Paste.glance) == nil)
        board.clearContents()
        board.setString("copied by hand", forType: .string)
        try? await Task.sleep(for: .milliseconds(300))
        #expect(there == "copied by hand")
    }

    @Test func aSlowAppPastesTheAnswerAndNotWhatWasCopiedBefore() async {
        var pasted: String?
        let paste = Paste(on: board, press: app(after: .milliseconds(1500)) { pasted = there })
        #expect(await paste.put("the answer") { false } == .read, "it was pasted, though nobody saw it")
        #expect(pasted == "the answer")
        #expect(await Paste.until { there == "the person's" })
    }

    /// An app that waits for the text answers no question about its field, and has no text while it is asked one.
    @Test func theFieldIsLookedAtOnlyOnceTheTextWasRead() async {
        var pasted: String?
        var early = false
        let paste = Paste(on: board, press: app(after: .milliseconds(300)) { pasted = there })
        let took = await paste.put("the answer") {
            if pasted == nil { early = true }
            return pasted != nil
        }
        #expect(took == .seen && !early)
    }

    @Test func whatNoAppReadIsNotPut() async {
        let paste = Paste(on: board, press: { _ in })
        #expect(await paste.put("the answer") { true } == .no)
        #expect(there == "the person's")
    }

    @Test func aSlowAppPastesWhatWasPutForItAndNotWhatIsCopiedNext() async {
        var pasted: String?
        var pressed = false
        let slow = app(after: .milliseconds(1500)) { pasted = there }
        let paste = Paste(on: board, press: {
            pressed = true
            slow($0)
        })
        async let took = paste.put("a word") { false }
        #expect(await Paste.until { pressed })
        paste.copy("the whole answer")
        #expect(await took == .read)
        #expect(pasted == "a word")
        #expect(await Paste.until { there == "the whole answer" })
    }

    @Test func twoAtOnceLoseNothing() async {
        let paste = Paste(on: board, press: { _ in })
        async let one = paste.put("one") { false }
        async let other = paste.put("other") { false }
        _ = await (one, other)
        #expect(await Paste.until(within: .seconds(2)) { there == "the person's" })
    }

    @Test func filesAreAskedForAsTextIs() async {
        let paste = Paste(on: board, press: app(after: .milliseconds(20)) {
            board.clearContents()
            board.writeObjects([NSURL(fileURLWithPath: "/tmp/a b.txt")])
        }, touches: { 0 })
        #expect(await paste.copiedFiles() == ["/tmp/a b.txt"])
        #expect(there == "the person's")
        #expect(await paste.copied() == nil, "a file is no text")
    }

    @Test func whatThePersonCopiesMeanwhileStays() async {
        let paste = Paste(on: board, press: app(after: .milliseconds(100)) {
            board.clearContents()
            board.setString("newer", forType: .string)
        })
        #expect(await paste.put("the answer") { false } == .no)
        #expect(there == "newer")
    }
}

@MainActor @Test func aRangeThatIsNoneIsNoRange() {
    #expect(Field.range(CFRange(location: kCFNotFound, length: 3)) == nil)
    #expect(Field.range(CFRange(location: 2, length: -1)) == nil)
    #expect(Field.range(CFRange(location: 2, length: 3)) == NSRange(location: 2, length: 3))
}

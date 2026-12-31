// A window that opens before the app under it has told of itself: what is said of it then and after, and in which order.
import AppKit
import Testing
@testable import LocalixDesk

/// An answer that comes when the test says so.
private struct Coming {
    let task: Task<String, Never>
    private let says: AsyncStream<String>.Continuation

    init() {
        let (said, says) = AsyncStream.makeStream(of: String.self)
        self.says = says
        task = Task {
            for await word in said { return word }
            return "nothing"
        }
    }

    func comes(_ word: String) { says.yield(word) }
}

@Suite @MainActor struct EarlyTests {
    @available(macOS 13, *)
    @Test func anAppThatHasNotToldOfItselfIsKnownByItsNameAndPlaceAlone() throws {
        let app = NSRunningApplication.current
        let said = try JSONEncoder().encode(Look.early(at: app, CGRect(x: 10, y: 20, width: 300, height: 200)))
        let look = try #require(try JSONSerialization.jsonObject(with: said) as? [String: Any])
        #expect(look["late"] as? Bool == true && look["text"] as? String == "")
        #expect((look["place"] as? [String: Double])?["width"] == 300)
        let spot = try #require(look["spot"] as? [String: Any])
        #expect((spot["app"] as? [String: String])?["name"] == app.localizedName ?? "")
        #expect((spot["path"] as? [Any])?.isEmpty == true)
    }

    @available(macOS 13, *)
    @Test func aLookThatCameInTimeSaysNothingOfBeingLate() throws {
        let said = try JSONEncoder().encode(Look(window: "w1", spot: .init(app: .init(.current))))
        let look = try #require(try JSONSerialization.jsonObject(with: said) as? [String: Any])
        #expect(look["late"] == nil)
    }

    @available(macOS 13, *)
    @Test func whatComesInTimeIsToldWholeAndLeavesNoRest() async {
        var heard: [String] = []
        let (soon, whole) = (Soon<String> { heard.append($0) }, Coming())
        soon.tells(whole.task)
        soon.tells(by: .now + .milliseconds(200)) { "early" }
        whole.comes("whole")
        #expect(await Paste.until { heard == ["whole"] })
        try? await Task.sleep(for: .milliseconds(250))
        #expect(heard == ["whole"] && !soon.isEarly)
        #expect(await soon.rest() == nil)
    }

    @available(macOS 13, *)
    @Test func whatIsLateIsToldOfEarlyAndTheWholeWaitsForWhoAsksAgain() async {
        var heard: [String] = []
        let (soon, whole) = (Soon<String> { heard.append($0) }, Coming())
        soon.tells(whole.task)
        soon.tells(by: .now + .milliseconds(10)) { "early" }
        #expect(await Paste.until { heard == ["early"] && soon.isEarly })
        async let rest = soon.rest()
        whole.comes("whole")
        #expect(await rest == "whole")
        #expect(heard == ["early"] && !soon.isEarly)
        // It is heard once: the next who asks looks anew.
        #expect(await soon.rest() == nil)
    }

    @available(macOS 13, *)
    @Test func whereNothingIsKnownEarlyTheWholeIsWaitedFor() async {
        var heard: [String] = []
        let (soon, whole) = (Soon<String> { heard.append($0) }, Coming())
        soon.tells(whole.task)
        soon.tells(by: .now + .milliseconds(10)) { nil }
        try? await Task.sleep(for: .milliseconds(60))
        #expect(heard.isEmpty && !soon.isEarly)
        whole.comes("whole")
        #expect(await Paste.until { heard == ["whole"] })
    }

    @available(macOS 13, *)
    @Test func theWholeThatComesWhileTheEarlyIsBeingFoundIsTheOneThatIsTold() async {
        var heard: [String] = []
        let (soon, whole) = (Soon<String> { heard.append($0) }, Coming())
        soon.tells(whole.task)
        soon.tells(by: .now + .milliseconds(10)) {
            whole.comes("whole")
            _ = await Paste.until { !heard.isEmpty }
            return "early"
        }
        #expect(await Paste.until { !heard.isEmpty })
        try? await Task.sleep(for: .milliseconds(60))
        #expect(heard == ["whole"] && !soon.isEarly)
    }

    /// The system goes on naming the app that was left for a while: which one the window opens over is known only then.
    @available(macOS 13, *)
    @Test func whatIsKnownOnlyAfterTheTimeIsToldOfAtOnce() async {
        var heard: [String] = []
        let (soon, whole, since) = (Soon<String> { heard.append($0) }, Coming(), ContinuousClock.now)
        soon.tells(whole.task)
        try? await Task.sleep(for: .milliseconds(40))
        #expect(heard.isEmpty)
        soon.tells(by: since + .milliseconds(10)) { "early" }
        #expect(await Paste.until(within: .milliseconds(200)) { heard == ["early"] })
        whole.comes("whole")
        #expect(await soon.rest() == "whole")
    }

    @available(macOS 13, *)
    @Test func whatIsChosenInATerminalIsReadAndNeverPutRight() {
        var look = Look(window: "", spot: .init(app: .init(.current)))
        look.chosen("ls -la", mute: true)
        #expect(look.spot.chosen.text == "ls -la" && !look.spot.chosen.editable && look.text.isEmpty)
        look.chosen("teh cat", mute: false)
        #expect(look.spot.chosen.editable && look.text == "teh cat")
    }

    @Test func theWindowInFrontOfAnAppsOthersIsWhereItStands() {
        let place = CGRect(x: 1, y: 2, width: 3, height: 4)
        let all = [
            Window(id: 1, owner: 7, layer: 25, frame: .zero), Window(id: 2, owner: 8, layer: 0, frame: .zero),
            Window(id: 3, owner: 7, layer: 0, frame: .zero, isClear: true), Window(id: 4, owner: 7, layer: 0, frame: place),
            Window(id: 5, owner: 7, layer: 0, frame: .zero),
        ]
        #expect(Window.front(of: 7, among: all) == place)
        #expect(Window.front(of: 9, among: all) == nil)
    }
}

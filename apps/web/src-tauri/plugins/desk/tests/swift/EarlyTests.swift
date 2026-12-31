// A window that opens before the app under it has told of itself: what is said of it then, and that this is said once.
import AppKit
import Testing
@testable import LocalixDesk

@Suite struct EarlyTests {
    @available(macOS 13, *)
    @Test func anAppThatHasNotToldOfItselfIsKnownByItsNameAlone() throws {
        let app = NSRunningApplication.current
        let said = try JSONEncoder().encode(Look.early(at: app))
        let look = try #require(try JSONSerialization.jsonObject(with: said) as? [String: Any])
        #expect(look["late"] as? Bool == true)
        #expect(look["text"] as? String == "" && look["place"] == nil)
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
    @MainActor
    @Test func whoAskedIsAnsweredOnceByWhatComesFirst() {
        var heard: [String] = []
        let told = Once<String> { heard.append($0) }
        #expect(!told.isOver)
        told("early")
        told("whole")
        #expect(heard == ["early"] && told.isOver)
    }
}

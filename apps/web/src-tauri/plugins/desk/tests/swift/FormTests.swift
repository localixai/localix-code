// A form that is written at one go: what is kept of its fields until all of them are looked at.
import ApplicationServices
import Foundation
import Testing

@testable import LocalixDesk

@MainActor
struct FormTests {
    private let name = Node(app: 1)
    private let city = Node(app: 2)

    @Test func aFieldWrittenTwiceIsLookedAtForWhatItWasGivenLast() {
        let form = Form()
        form.wrote("Ada", into: name, as: "Name")
        form.wrote("Patras", into: city, as: "City", isPicked: true)
        form.wrote("Ada Lovelace", into: name, as: "Name")
        #expect(form.fields.map(\.text) == ["Patras", "Ada Lovelace"])
        #expect(form.fields.map(\.isPicked) == [true, false])
        #expect(!form.isOver)
    }

    @Test func anActSaysThatAnotherFieldFollows() throws {
        let read = { (json: String) in try JSONDecoder().decode(ActAsk.self, from: Data(json.utf8)) }
        #expect(try read(#"{"op":"type","ref":"e1","value":"Ada","more":true}"#).more == true)
        #expect(try read(#"{"op":"type","ref":"e1","value":"Ada"}"#).more == nil)
    }
}

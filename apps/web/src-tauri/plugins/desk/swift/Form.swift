// A form that is written at one go. As where a browser fills one in for a person, no field of it is waited for alone: once the last is
// written all of them are looked at again, since a page may put back what it had, and may bring a list anew by what was chosen before it.
import ApplicationServices
import Foundation

@available(macOS 13, *)
@MainActor
final class Form {
    /// A field as it was written.
    struct Field: Sendable {
        let node: Node
        let name: String
        let text: String
        /// It was picked from a list.
        let isPicked: Bool

        /// What it shows of that now.
        var shown: Hand.Showing {
            let now = node.string(kAXValueAttribute) ?? ""
            guard isPicked else { return Hand.Showing(now, of: text) }
            return Hand.found(text, in: [now]) == nil ? .another(now) : .it
        }
    }

    private(set) var fields: [Field] = []
    private var last = ContinuousClock.now
    /// What nobody has ended is no part of what is done so long after.
    private static let over = Duration.seconds(10)

    var isOver: Bool { last.duration(to: .now) > Self.over }

    func wrote(_ text: String, into node: Node, as name: String, isPicked: Bool = false) {
        fields.removeAll { $0.node == node }
        fields.append(Field(node: node, name: name, text: text, isPicked: isPicked))
        last = .now
    }
}

@available(macOS 13, *)
extension Hand {
    /// All of a form, once the app has come to rest. What it says is what the agent is to know of it; `form:` before an error says that it is of another field than the last.
    func looks(at form: Form) async throws(Words) -> String? {
        var said: [String] = []
        for field in await form.fields {
            // An app that has drawn its fields anew since has another one there.
            guard let facts = await off({ Facts(field.node) }), facts.label == field.name else { continue }
            var shown = await off { field.shown }
            if !shown.isTaken, field.isPicked {
                _ = try await select(field.text, in: facts, asked: false)
                shown = await off { field.shown }
            }
            switch shown {
            case .it: continue
            case let .written(now): said.append("\(Self.said(facts)) shows \"\(now.shown.first(80))\".")
            case let .another(now):
                throw Words("form: \(Self.said(facts)) shows \(now.isEmpty ? "nothing" : "\"\(now.shown.first(80))\"") and not what was written: the app has put that in its place")
            }
        }
        return said.isEmpty ? nil : said.map { $0.first(1).uppercased() + String($0.dropFirst()) }.joined(separator: " ")
    }
}

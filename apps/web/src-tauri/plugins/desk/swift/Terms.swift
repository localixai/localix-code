// The words an app takes commands in: what kinds of things it has, what each is told by and holds, and what can be done with
// them. An app brings its own in its bundle, and a part of it may be the system's, common to all.
import Foundation
import OSAKit

/// The words as the page has them (`packages/hands/src/commands/terms.ts`).
@available(macOS 13, *)
struct Terms: Encodable, Sendable {
    struct Field: Encodable, Sendable {
        let name, code: String
        let type: [String]
        /// It is several of them.
        var list: Bool?
        /// It is only read.
        var fixed: Bool?
        var optional: Bool?
    }

    struct Kind: Encodable, Sendable {
        let name, code: String
        var plural, inherits: String?
        /// It adds to the kind of that name, and is none itself.
        var extends: Bool?
        let fields: [Field]
        let holds: [String]
    }

    struct Command: Encodable, Sendable {
        let name, code: String
        let direct: Field?
        let fields: [Field]
        let answers: [String]
    }

    struct Choice: Encodable, Sendable {
        let name, code: String
        let of: [Field]
    }

    let kinds: [Kind]
    let commands: [Command]
    let choices: [Choice]

    private static let own = "file:///System/Library/"

    /// Of the app at `place`, as they are written in its bundle; none, they are not. One that has them written nowhere would be started by the system for them and sent an
    /// event, with nobody asked, so they are never looked for by this.
    static func of(_ place: URL) throws(Words) -> Terms? {
        guard says("OSAScriptingDefinition", place) != nil else { return nil }
        return try read(from: place)
    }

    /// Whether it takes commands though its bundle does not say which: it tells them itself, as it runs.
    static func tellsAsItRuns(_ place: URL) -> Bool {
        let enabled = says("NSAppleScriptEnabled", place)
        return enabled as? Bool == true || ["yes", "true", "1"].contains((enabled as? String)?.lowercased())
    }

    /// Of one that runs and may be told something from here: the system asks the app itself.
    static func told(by place: URL) throws(Words) -> Terms? { try read(from: place) }

    private static func says(_ key: String, _ place: URL) -> Any? { (CFBundleCopyInfoDictionaryInDirectory(place as CFURL) as? [String: Any])?[key] }

    private static func read(from place: URL) throws(Words) -> Terms? {
        var told: Unmanaged<CFData>?
        guard OSACopyScriptingDefinitionFromURL(place as CFURL, 0, &told) == noErr, let data = told?.takeRetainedValue() as Data? else { return nil }
        do { return Terms(try read(data)) } catch { throw Words("its commands cannot be read: \(error.localizedDescription)") }
    }

    /// Another file is taken in only of the system's own: an app says itself which.
    private static func read(_ data: Data) throws -> XMLElement {
        let plain = try XMLDocument(data: data, options: [.nodeLoadExternalEntitiesNever])
        let parts = plain.rootElement().map(included) ?? []
        let isOwn = parts.allSatisfy { $0.replacingOccurrences(of: "file://localhost/", with: "file:///").hasPrefix(own) && !$0.contains("..") }
        // What is taken in is an outer thing too, and would not be with those shut out.
        let whole = parts.isEmpty || !isOwn ? plain : try XMLDocument(data: data, options: [.documentXInclude])
        return whole.rootElement() ?? XMLElement(name: "dictionary")
    }

    private static func included(in element: XMLElement) -> [String] {
        let own = element.localName == "include" ? [element.says("href")] : []
        return own + (element.children ?? []).compactMap { $0 as? XMLElement }.flatMap(included)
    }

    init(_ root: XMLElement) {
        let suites = root.elements(forName: "suite")
        let all = { (name: String) in suites.flatMap { $0.elements(forName: name) } }
        kinds = all("class").map { Kind($0) } + all("class-extension").map { Kind($0, extends: true) } + all("record-type").map { Kind($0) }
        commands = all("command").compactMap(Command.init)
        choices = all("enumeration").map { one in Choice(name: one.says("name"), code: one.says("code"), of: one.elements(forName: "enumerator").map(Field.init)) }
    }
}

@available(macOS 13, *)
private extension Terms.Field {
    init(_ element: XMLElement) {
        let types = element.elements(forName: "type")
        self.init(
            name: element.says("name"), code: element.says("code"), type: element.types,
            list: types.contains { $0.says("list") == "yes" } ? true : nil,
            fixed: element.says("access") == "r" ? true : nil, optional: element.says("optional") == "yes" ? true : nil
        )
    }
}

@available(macOS 13, *)
private extension Terms.Kind {
    init(_ element: XMLElement, extends: Bool = false) {
        let contents = element.elements(forName: "contents").map { one in
            Terms.Field(name: one.says("name").isEmpty ? "contents" : one.says("name"), code: one.says("code").isEmpty ? "pcnt" : one.says("code"), type: one.types)
        }
        let name = element.says(extends ? "extends" : "name")
        let (plural, inherits) = (element.says("plural"), element.says("inherits"))
        self.init(
            name: name, code: element.says("code"), plural: plural.isEmpty ? nil : plural, inherits: inherits.isEmpty ? nil : inherits,
            extends: extends ? true : nil, fields: element.elements(forName: "property").map(Terms.Field.init) + contents,
            holds: element.elements(forName: "element").map { $0.says("type") }
        )
    }
}

@available(macOS 13, *)
private extension Terms.Command {
    init?(_ element: XMLElement) {
        guard element.says("code").unicodeScalars.count == 8 else { return nil }
        self.init(
            name: element.says("name"), code: element.says("code"), direct: element.elements(forName: "direct-parameter").first.map(Terms.Field.init),
            fields: element.elements(forName: "parameter").map(Terms.Field.init), answers: element.elements(forName: "result").first?.types ?? []
        )
    }
}

private extension XMLElement {
    func says(_ name: String) -> String { attribute(forName: name)?.stringValue ?? "" }

    var types: [String] {
        let all = elements(forName: "type").map { $0.says("type") }
        return all.isEmpty ? [says("type")].filter { !$0.isEmpty } : all
    }
}

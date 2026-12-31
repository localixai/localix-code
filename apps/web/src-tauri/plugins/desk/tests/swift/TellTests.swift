// What goes to an app in a command and comes from one, and the words it brings of itself: with no app told anything.
import AppKit
import Foundation
import Testing
@testable import LocalixDesk

struct TellTests {
    private func read(_ json: String) throws -> Worth { try JSONDecoder().decode(Worth.self, from: Data(json.utf8)) }

    /// Where a note of a folder is, as a program says it.
    private let note = Worth.thing(
        want: "note", form: "name", key: .text("Groceries"),
        from: .thing(want: "cfol", form: "indx", key: .number(-1), from: nil)
    )

    @Test func everyValueComesBackFromTheSystemAsItWasTold() {
        let all: [Worth] = [
            .text("Привет, 世界"), .number(3), .number(-0.5), .flag(true), .flag(false), .missing, .type("note"), .choice("yes "), .date(1_800_000_000),
            .file("/tmp/a b.txt"), .list([.number(1), .list([.text("a")]), .missing]), .record(["pnam": .text("Trip"), "pinn": .flag(true)]),
            .named(["whose": .text("Ada")]), note, .thing(want: "note", form: "indx", key: .ordinal("all "), from: nil),
            .thing(want: "prop", form: "prop", key: .type("pnam"), from: note), .numbers("frame", [10, 20, 310, 220]),
        ]
        for one in all { #expect(Worth(one.descriptor) == one) }
    }

    @Test func aProgramsOwnWordsForItAreRead() throws {
        #expect(try read(#"{"want":"note","form":"name","key":"Groceries","from":{"want":"cfol","form":"indx","key":-1}}"#) == note)
        #expect(try read(#"[1, true, null, {"file":"~/a"}, {"date":5}]"#) == .list([.number(1), .flag(true), .missing, .file("~/a"), .date(5)]))
        let test = Worth.test(is: "=   ", .thing(want: "prop", form: "prop", key: .type("pnam"), from: .it), .text("Trip"))
        #expect(try read(#"{"how":"NOT ","tests":[{"test":"=   ","of":[{"want":"prop","form":"prop","key":{"type":"pnam"},"from":{"it":true}},"Trip"]}]}"#)
            == .tests(how: "NOT ", [test]))
        #expect(try read(#"{"place":"end ","of":"x"}"#) == .place("end ", of: .text("x")))
        #expect(throws: DecodingError.self) { try read(#"{"what":1}"#) }
        #expect(throws: DecodingError.self) { try read(#"{"range":[1]}"#) }
    }

    @Test func whatIsAnsweredIsReadAsItWasWritten() throws {
        for one in [note, .numbers("frame", [1, 2, 3, 4]), .record(["pnam": .missing]), .bytes("PNGf", 12), .choice("no  ")] {
            let json = try JSONEncoder().encode(one)
            if case .bytes = one { #expect(String(decoding: json, as: UTF8.self).contains(#""size":12"#)) } else {
                #expect(try JSONDecoder().decode(Worth.self, from: json) == one)
            }
        }
    }

    @Test func anAppTellsItsKindsItsCommandsAndWhatThereIsToChooseFrom() throws {
        let own = """
        <dictionary><suite name="Notes" code="note">
          <enumeration name="colour" code="ncol"><enumerator name="light yellow" code="cyel"/></enumeration>
          <class name="note" code="note" plural="notes" inherits="item">
            <contents name="body" code="body" type="text"/>
            <property name="name" code="pnam" type="text"/>
            <property name="id" code="ID  " type="text" access="r"/>
            <property name="tags" code="tags"><type type="text" list="yes"/></property>
            <element type="attachment"/>
          </class>
          <class-extension extends="application"><element type="note"/></class-extension>
          <command name="show" code="noteshow"><direct-parameter type="note"/>
            <parameter name="separately" code="sepa" type="boolean" optional="yes"/><result type="note"/></command>
          <command name="odd" code="x"/>
        </suite></dictionary>
        """
        let terms = Terms(try #require(try XMLDocument(xmlString: own).rootElement()))
        let note = try #require(terms.kinds.first)
        #expect((note.name, note.code, note.plural, note.inherits) == ("note", "note", "notes", "item"))
        #expect(note.fields.map(\.name) == ["name", "id", "tags", "body"])
        #expect((note.fields[1].fixed, note.fields[2].list, note.fields[2].type) == (true, true, ["text"]))
        #expect(note.holds == ["attachment"])
        #expect((terms.kinds[1].name, terms.kinds[1].extends, terms.kinds[1].holds) == ("application", true, ["note"]))
        // One with no code of its own is no command anybody can give.
        #expect(terms.commands.map(\.name) == ["show"])
        #expect((terms.commands[0].direct?.type, terms.commands[0].fields.first?.optional, terms.commands[0].answers) == (["note"], true, ["note"]))
        #expect(terms.choices.first?.of.first?.code == "cyel")
    }

    @Test func theFindersOwnWordsAreReadFromIt() throws {
        let terms = try #require(try Terms.of(URL(fileURLWithPath: "/System/Library/CoreServices/Finder.app")))
        #expect(terms.kinds.contains { $0.name == "folder" && $0.holds.contains("file") })
        #expect(terms.commands.contains { $0.name == "reveal" })
        // What is common to all apps is the system's file, which is taken in.
        let notes = try #require(try Terms.of(URL(fileURLWithPath: "/System/Applications/Notes.app")))
        #expect(notes.kinds.contains { $0.name == "window" && !$0.code.isEmpty })
    }

    /// The system would start such an app to ask it, and the person with it.
    @Test func wordsThatStandNowhereAreNotLookedForByStartingTheApp() throws {
        let place = FileManager.default.temporaryDirectory.appending(path: "words-\(UUID().uuidString).app")
        defer { try? FileManager.default.removeItem(at: place) }
        func isTold(_ info: [String: Any]) throws -> (Terms?, Bool) {
            let folder = place.appending(path: "Contents")
            try? FileManager.default.removeItem(at: place)
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            try PropertyListSerialization.data(fromPropertyList: info, format: .xml, options: 0).write(to: folder.appending(path: "Info.plist"))
            return (try Terms.of(place), Terms.tellsAsItRuns(place))
        }
        for enabled in [true, "YES"] as [Any] {
            let (terms, tells) = try isTold(["CFBundleIdentifier": "test.words", "NSAppleScriptEnabled": enabled])
            #expect(terms == nil && tells)
        }
        #expect(try isTold(["CFBundleIdentifier": "test.words", "NSAppleScriptEnabled": false]).1 == false)
        #expect(try isTold(["CFBundleIdentifier": "test.words"]).1 == false)
        let edit = URL(fileURLWithPath: "/System/Applications/TextEdit.app")
        #expect(try Terms.of(edit) == nil && Terms.tellsAsItRuns(edit))
    }

    @Test func aPathAndAnAddressAreOpenedAndAnAppIsCalledByItsName() {
        #expect(Opens("~/Letters/letter.txt")?.name == "letter.txt")
        #expect(Opens("https://example.com/a")?.name == "example.com")
        for name in ["Safari", "/Applications/Safari.app", "mailto:ada@example.com", "file:///etc/hosts", "https://"] { #expect(Opens(name) == nil, "\(name)") }
    }

    /// A letter of the same name in another folder is another letter, and a page of the same site another page.
    @Test func whatStandsInAWindowIsTheFileOrThePageThatWasAskedForAndNoOther() {
        let (letter, other) = (URL(fileURLWithPath: "/tmp/Letters/letter.txt"), URL(fileURLWithPath: "/tmp/Other/letter.txt"))
        #expect(Opens.file(letter, title: "", is: letter) == .it)
        #expect(Opens.file(other, title: "letter.txt", is: letter) == .another)
        // An app that does not say has it in its title, or nobody knows.
        #expect(Opens.file(nil, title: "letter.txt — Letters", is: letter) == .it)
        #expect(Opens.file(nil, title: "Welcome", is: letter) == .unknown)
        let page = URL(string: "https://example.com/a?b=1")!
        #expect(Opens.page("https://example.com/a?b=1#top", is: page, before: nil) == .it)
        #expect(Opens.page("https://example.com/old", is: page, before: "https://example.com/old") == .another)
        #expect(Opens.page("https://example.com/sign-in", is: page, before: "https://example.com/old") == .it)
        #expect(Opens.page("https://www.example.com/a?b=1", is: page, before: nil) == .it)
        #expect(Opens.page("https://example.org/a", is: page, before: nil) == .another)
        #expect(Opens.page(nil, is: page, before: nil) == .unknown)
    }

    /// A program may put any number where a side of a frame is meant.
    @Test func aFrameHasNoSideThatIsTooFar() {
        #expect(Worth.side(12.4) == 12 && Worth.side(-5) == -5)
        #expect(Worth.side(1e300) == Int16.max && Worth.side(-Double.infinity) == Int16.min && Worth.side(.nan) == 0)
        #expect(Worth(Worth.numbers("frame", [1e300, 2, .nan, 4]).descriptor) == .numbers("frame", [Double(Int16.max), 2, 0, 4]))
    }

    @Test func thePagesOfLocalixCodeAreKnownByTheirAddress() {
        for address in ["https://code.localix.ai/x", "https://ID.localix.ai"] { #expect(Own.has(address), "\(address)") }
        for address in ["https://localix.ai/code", "https://code.localix.ai.example.com", "file:///code.localix.ai", ""] { #expect(!Own.has(address), "\(address)") }
        #expect(!Own.has(nil))
    }

    @Test func aProgramIsNotOpenedHoweverItIsCalledAndNothingIsPutWhereItBeginsByItself() throws {
        for name in ["/tmp/a.command", "/tmp/Helper.APP", "/tmp/a.workflow", "/tmp/a.pkg", "/tmp/a.fileloc", "/tmp/a.shortcut"] {
            #expect(Opens.isProgram(URL(fileURLWithPath: name)), "\(name)")
        }
        for name in ["/tmp/a.txt", "/tmp/a.pdf", "/tmp/a.html", "/tmp/a.pages", "/tmp/a", "/tmp/a.png", "/tmp/a.js", "/tmp/a.py"] { #expect(!Opens.isProgram(URL(fileURLWithPath: name)), "\(name)") }
        #expect(Opens("/tmp/Helper.APP") == nil)
        for path in ["~/Library/LaunchAgents/a.plist", "/Library/LaunchDaemons", "~/.zshrc", "~/.ssh/config", "~/Library/../Library/LaunchAgents/a"] { #expect(Opens.isBegun(path), "\(path)") }
        for path in ["~/Letters/a.pdf", "/tmp/launchagents.txt", "~/Documents/.hidden/a"] { #expect(!Opens.isBegun(path), "\(path)") }
        let ask = try JSONDecoder().decode(TellAsk.self, from: Data(#"{"app":"x","command":"aevtodoc","direct":["/tmp/a.command",{"file":"/tmp/b.txt"}],"fields":{"usin":{"record":{"x":{"file":"~/c"}}}}}"#.utf8))
        #expect(Set(ask.files.map(\.lastPathComponent)) == ["a.command", "b.txt", "c"])
    }

    @Test func aSumIsTypedWithNoFieldAndWordsAreNot() {
        for sum in ["1234*5678=", "(3.5 + 4) / 2", "10%"] { #expect(Hand.isReckoned(sum), "\(sum)") }
        for text in ["delete", "1a", "12\n", "٣"] { #expect(!Hand.isReckoned(text), "\(text)") }
    }
}

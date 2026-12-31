// What an outline says of a window, and what a name finds in it: of a tree of the test's own.
import CoreGraphics
import Foundation
import Testing
@testable import LocalixDesk

private func text(_ words: String, away: Bool = false) -> Item { Item(role: "text", name: words, ref: "e0", away: away) }
private func control(_ role: String, _ name: String, _ ref: String, value: String? = nil, states: [String] = []) -> Item {
    Item(role: role, name: name, value: value, states: states, ref: ref)
}

private func lines(_ items: [Item], most: Int = Lines.most) -> String { Lines.text(of: items.compactMap { $0.told() }, most: most) }

struct OutlineTests {
    @Test func aPictureIsNoWordOfARowThatHasItsOwn() {
        let icon = Item(role: "img", name: "Arrow Down Circle", ref: "e3")
        #expect(lines([Item(role: "row", ref: "e1", kids: [icon, text("Downloads")])]) == "- row \"Downloads\" [ref=e1]")
        #expect(lines([Item(role: "row", ref: "e1", kids: [icon])]) == "- row \"Arrow Down Circle\" [ref=e1]")
    }

    @Test func aProgramIsGivenTheThingsThemselvesAndNothingIsCut() throws {
        let long = String(repeating: "a", count: 900)
        let list = Item(role: "list", name: "Chats", ref: "e1", kids: [
            Item(role: "row", ref: "e2", kids: [text("Anna"), text(long)]),
            control("switch", "Mute", "e5", value: "on", states: ["checked"]),
        ])
        let told = Outline([list], title: "Chats", url: "app://a", epoch: "1", isTree: true)
        #expect(told.outline.isEmpty && told.elements.isEmpty)
        let encoder = JSONEncoder()
        encoder.outputFormatting = .sortedKeys
        #expect(String(decoding: try encoder.encode(told.tree), as: UTF8.self) == """
        [{"e":"e1","k":[{"e":"e2","n":"Anna \(long)","r":"row"},{"e":"e5","n":"Mute","r":"switch","s":["checked"],"v":"on"}],"n":"Chats","r":"list"}]
        """)
    }

    @Test func aListSaysHowMuchOfItIsOutOfSight() {
        let list = Item(role: "list", name: "Chats", ref: "e1", more: 9, kids: [control("option", "Anna", "e2")])
        #expect(lines([list]) == "- list \"Chats\" [ref=e1]\n  - option \"Anna\" [ref=e2]\n  - … 9 more, out of sight")
    }

    @Test func aRowSaysWhatItsNameIsMadeOf() {
        let row = Item(role: "row", ref: "e1", kids: [
            Item(role: "img", name: "avatar"), Item(kids: [text("Anna Smith"), text("See you at 7")]), control("button", "Pin", "e2"),
        ])
        #expect(Element.all(of: [row].compactMap { $0.told() }).first?.parts == ["Anna Smith", "See you at 7", "Pin"])
        #expect(Element.all(of: [Item(role: "row", ref: "e1", kids: [text("Anna")])].compactMap { $0.told() }).first?.parts == nil)
    }

    @Test func aNameTellsAListFromAButtonThatIsCalledTheSame() {
        let tree = Item(role: "tree", name: "list view", ref: "e2", kids: [control("row", "a.txt", "e3")])
        let found = Element.called("list view", in: [control("radio", "list view", "e1"), tree])
        #expect(found.map(\.ref) == ["e1", "e2"])
        #expect(found.map(\.holds) == [nil, true])
    }

    @Test func aThingIsALineAsAPageHasIt() {
        let form = Item(role: "form", name: "Mail", kids: [
            Item(kids: [control("textbox", "Subject", "e4", value: "Re:\n trip", states: ["focused"])]),
            control("checkbox", "Urgent", "e5", states: ["checked", "disabled"]),
            control("textbox", "Password", "e6"),
            text("Sent"), text("today"),
            control("button", "Send", "e2"),
        ])
        #expect(lines([form]) == """
        - form "Mail"
          - textbox "Subject" [focused] [ref=e4]: Re:⏎trip
          - checkbox "Urgent" [checked] [disabled] [ref=e5]
          - textbox "Password" [ref=e6]
          - text "Sent today"
          - button "Send" [ref=e2]
        """)
    }

    @Test func whatSaysNothingIsNotTold() {
        #expect(lines([Item(kids: [Item(role: "group")]), Item(role: "list"), text("·"), Item(role: "img")]) == "")
        #expect(lines([Item(role: "group", ref: "e1", kids: [text("Hi")])]) == "- text \"Hi\"")
    }

    @Test func aRowIsItsWordsAndTheControlsInIt() {
        let row = Item(role: "row", ref: "e7", kids: [
            Item(role: "cell", ref: "e8", kids: [text("Ana")]),
            Item(role: "cell", ref: "e9", kids: [text("Re: trip"), control("button", "Delete", "e10")]),
        ])
        #expect(lines([Item(role: "table", kids: [row])]) == """
        - table
          - row "Ana | Re: trip Delete" [ref=e7]
            - button "Delete" [ref=e10]
        """)
    }

    @Test func aHeadingOrALinkSaysItsWordsOnce() {
        let link = Item(role: "link", ref: "e1", kids: [text("Read more")])
        #expect(lines([link]) == "- link \"Read more\" [ref=e1]")
        #expect(lines([Item(role: "heading", ref: "e2", kids: [link])]) == """
        - heading "Read more"
          - link "Read more" [ref=e1]
        """)
    }

    /// A page may take presses as a whole, and is no button for it.
    @Test func aPaneThatCanBePressedIsNoButton() {
        let kids = (0 ..< 20).map { control("button", "Go \($0)", "e\($0)") }
        let told = Item(role: "button", ref: "e99", kids: kids).told()
        #expect(told?.role == nil && told?.kids.count == 20)
    }

    /// A page has its dialog at the end of its elements, after more rows than are told.
    @Test func aDialogIsToldFirstWhereNotAllHasRoom() {
        let rows = (0 ..< 40).map { Item(role: "button", name: "Row \($0)", ref: "e\($0)") }
        let dialog = Item(role: "dialog", name: "New message", kids: [Item(role: "button", name: "Send", ref: "e90")])
        let page = [Item(role: "group", name: "Mail", kids: rows + [dialog])]
        let cut = Lines.text(of: page, most: 400)
        #expect(cut.hasPrefix("- dialog \"New message\"\n  - button \"Send\" [ref=e90]\n- group \"Mail\""))
        // With room for all it stands where it is.
        #expect(Lines.text(of: page).hasPrefix("- group \"Mail\"\n  - button \"Row 0\""))
    }

    @Test func aLongWindowLosesFirstWhatIsAway() {
        var far = control("button", "Far", "e2")
        far.away = true
        let items = [control("button", "Near", "e1"), text(String(repeating: "word ", count: 60), away: true), far]
        #expect(lines(items, most: 200) == "- button \"Near\" [ref=e1]\n- button \"Far\" [ref=e2]")
        let many = (0 ..< 1000).map { control("button", "Button number \($0)", "e\($0)") }
        let told = lines(many)
        #expect(told.utf16.count <= Lines.most && told.hasSuffix("… (the outline stops here)"))
    }

    @Test func controlsOfOneNameAreToldByTheirRow() {
        let rows = ["Ana", "Ben"].enumerated().map { at, name in
            Item(role: "row", name: name, ref: "e\(at)", kids: [control("button", "Delete", "e1\(at)")])
        }
        let found = Element.all(of: rows).filter { $0.role == "button" }
        #expect(found.map(\.of) == ["Ana", "Ben"])
        #expect(Element.all(of: [control("button", "Send", "e1"), text("Hi")]) == [Element(control("button", "Send", "e1"))])
    }

    /// A person is asked about it, so it has to be told from the others.
    @Test func aControlWithNoNameIsToldByWhatStandsByIt() {
        let row = Item(role: "row", name: "Books", ref: "e1", kids: [control("switch", "", "e2")])
        let pane = [text("Clipboard"), control("switch", "", "e3"), control("button", "", "e4")]
        #expect(Element.all(of: [row] + pane).map(\.of) == [nil, "Books", "Clipboard", nil])
    }

    @Test func theWindowsTitleIsSaidOnceButNamesItsRow() {
        let row = Item(role: "row", ref: "e1", kids: [Item(role: "cell", ref: "e2", kids: [text("Spotlight")])])
        let items = Item.untitled([Item(role: "tree", ref: "e3", kids: [row]), text("Spotlight"), text("Finds things")], "Spotlight")
        #expect(lines(items) == """
        - tree [ref=e3]
          - row "Spotlight" [ref=e1]
        - text "Finds things"
        """)
    }

    @Test func aNameIsFoundInWordsAlone() {
        let card = Item(role: "group", name: "Weekend rides", ref: "e1", kids: [text("Weekend  Rides"), control("button", "Weekend rides", "e3")])
        let found = Element.saying("weekend rides", in: [card])
        #expect(found.count == 1 && found.first?.role == "text" && found.first?.ref == "e0")
        #expect(Element.saying("", in: [card]).isEmpty)
    }

    /// A file's name on a Mac is a field that has none itself.
    @Test func aFieldWithNoNameIsToldByWhatStandsInIt() {
        let file = control("textbox", "", "e1", value: " note\n.txt " + String(repeating: "x", count: 100))
        #expect(Element(file)?.says == "note .txt " + String(repeating: "x", count: 70))
        #expect(Element(control("textbox", "Subject", "e2", value: "Re:"))?.says == nil)
        #expect(Element(control("textbox", "", "e3"))?.says == nil && Element(control("slider", "", "e4", value: "0.5"))?.says == nil)
        let row = Element(control("row", "note.txt | Today | 4 bytes", "e5"))
        #expect(row?.isCalled("Note.txt") == true && row?.isCalled("note") == false && row?.isCalled("") == false)
    }

    /// The line under a list of three hundred, which the walk of all of it does not come to.
    @Test func aLineInSightIsFoundThoughAListIsLong() {
        let sight = [control("row", "file-001.txt", "e1"), Item(role: "text", name: "300 items, 34 GB available", ref: "e9")]
        let seen = Element.called("300 items", in: sight)
        #expect(seen.map(\.ref) == ["e9"])
        let found = Outline([sight[0]], title: "", url: "", names: ["300 items"], epoch: "1.1", seen: seen).elements
        #expect(found.map(\.ref) == ["e1", "e9"])
        // A control that has the words is meant before a line that has them too.
        let button = control("button", "Show 300 items", "e2")
        #expect(Outline([button, sight[1]], title: "", url: "", names: ["300 items"], epoch: "1.1").elements.map(\.ref) == ["e2"])
    }

    @Test func aMenuIsToldAsItIsSeen() {
        let line = control("menuitem", "", "e2")
        #expect(lines([control("menuitem", "Open", "e1"), line, control("menuitem", "Copy", "e3")]) == """
        - menuitem "Open" [ref=e1]
        - menuitem "Copy" [ref=e3]
        """)
        // The second of a pair is in its place while Option is held.
        let place = { (y: Double) in CGRect(x: 0, y: y, width: 100, height: 20) }
        let all: [(String, CGRect?)] = [("Compress", place(0)), ("Compress", place(0)), ("Copy", place(20)), ("a", nil), ("b", nil)]
        #expect(Walk.shown(all, at: { $0.1 }).map(\.0) == ["Compress", "Copy", "a", "b"])
    }

    @Test func aNameIsFoundAtTheEndOfALongList() {
        let files = (0 ..< 4000).map { control("button", "f\($0).txt", "e\($0)") }
        let found = Outline(files, title: "", url: "", names: ["f3999"], epoch: "1.1").elements
        #expect(found.count == Element.most && found.first?.name == "f3999.txt")
        let read = Outline(files, title: "", url: "", epoch: "1.1").elements
        #expect(read.first?.name == "f0.txt" && read.count == Element.most)
    }

    @Test func aRoleIsInTheWordsOfAPage() {
        #expect(Item.role("AXTextField", "AXSecureTextField") == "textbox")
        #expect(Item.role("AXTextField", "AXSearchField") == "searchbox")
        #expect(Item.role("AXCheckBox", "AXSwitch") == "switch")
        #expect(Item.role("AXPopUpButton", nil) == "combobox")
        #expect(Item.role("AXScrollArea", nil) == nil)
    }

    /// What was typed is read by it.
    @Test func theEndOfALineAndATabAreToldFromASpace() {
        let field = Item(role: "textbox", name: "Notes", value: "one  two\nthree\tfour \n", ref: "e1")
        #expect(Lines.line(field, "textbox") == "textbox \"Notes\" [ref=e1]: one two⏎three⇥four⏎")
        #expect(Lines.line(Item(role: "textbox", value: "\n", ref: "e1"), "textbox") == "textbox [ref=e1]")
    }

    @Test func aButtonAsWideAsAListLeadsOn() {
        #expect(Walk.isLine(CGRect(x: 0, y: 0, width: 460, height: 42)) && !Walk.isLine(CGRect(x: 0, y: 0, width: 132, height: 24)))
        #expect(Element(Item(role: "button", name: "About", ref: "e1", leads: true))?.leads == true)
        #expect(Element(Item(role: "button", name: "Erase", ref: "e1"))?.leads == nil)
    }

    @Test func aRefHoldsForAsLongAsItsWindowAndKeepsItsName() throws {
        let (one, other) = (Node(app: 1), Node(app: 2))
        var refs = Refs("7")
        refs.begin()
        let (first, ref) = (refs.epoch, refs.ref(for: one))
        refs.begin()
        #expect(refs.ref(for: other) != ref && refs.ref(for: one) == ref)
        #expect(try refs.node(ref, first) == one)
        #expect(try refs.node(ref, nil) == one)
        // To look a name up is no other outline: what was read holds, however many names a call goes by.
        for id in Int32(3) ..< 9 {
            refs.goOn()
            _ = refs.ref(for: Node(app: id))
        }
        #expect(try refs.node(ref, first) == one)
        // A question that lay over the window was read since: what stands under it is there still.
        for _ in 0 ..< 3 { refs.begin() }
        #expect(try refs.node(ref, first) == one && refs.ref(for: one) == ref)
        #expect(throws: Words("stale: no control has the ref e99")) { try refs.node("e99", nil) }
        // Another opening of the window has names of its own.
        #expect(throws: Words("stale: the window was opened again since: read it")) { try refs.node(ref, "6.1") }
    }

    /// Said by voice there are several names it may have: all go in one walk, and none hides another.
    @Test func severalNamesAreLookedForAtOnce() {
        let files = (0 ..< 4000).map { control("button", "f\($0).txt", "e\($0)") }
        let found = Outline(files + [text("Save it")], title: "", url: "", names: ["press f3998", "f3999", "save it"], epoch: "1.1").elements
        #expect(found.first?.name == "f3999.txt" && found.count == Element.most)
        let few = Outline([control("button", "Save", "e1"), text("Press save")], title: "", url: "", names: ["press save", "save"], epoch: "1.1").elements
        #expect(few.map(\.name) == ["Save", "Press save"])
    }

    /// A page that finds a name itself is believed only where a walk of all of it would find nothing else.
    @Test func whatAPageFoundIsTakenOnlyBeyondDoubt() {
        let save = control("button", "Save", "e1")
        #expect(Called.only([save, control("button", "Save as", "e2")], ["press save", "save"]) == "e1")
        // The likelier name is meant though both are there.
        #expect(Called.only([save, control("button", "Save now", "e2")], ["save now", "save"]) == "e2")
        #expect(Called.only([save, Item(kids: [control("link", "save", "e3")])], ["save"]) == nil)
        // A field may be called by the words that stand beside it.
        #expect(Called.only([save, Item(role: "group", kids: [text("Save:")])], ["save"]) == nil)
        let row = Item(role: "row", ref: "e4", kids: [Item(role: "cell", ref: "e5", kids: [text("Save")]), Item(role: "cell", ref: "e6", kids: [text("4 KB")])])
        #expect(row.told().flatMap { Called.only([$0], ["save"]) } == "e4")
        var away = save
        away.away = true
        #expect(Called.only([away], ["save"]) == nil && Called.only([text("Save")], ["save"]) == nil && Called.only([save], []) == nil)
    }
}

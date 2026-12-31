// A place of a picture on the screen, words that are waited for, a menu read by one path alone, and whose things over the app
// are never told: without an app.
import Foundation
import Testing
@testable import LocalixDesk

struct PlaceTests {
    private let shown = Shown(window: 7, frame: CGRect(x: 100, y: 50, width: 800, height: 600), width: 1568, height: 1176)

    @Test func aPlaceOfThePictureIsOneOfTheScreen() throws {
        let point = try shown.point(At(x: 784, y: 588, width: 1568, height: 1176), now: shown.frame)
        #expect(point == CGPoint(x: 500, y: 350))
    }

    @Test func aPlaceOfAWindowThatMovedIsRefused() {
        let at = At(x: 10, y: 10, width: 1568, height: 1176)
        for now in [shown.frame.offsetBy(dx: 1, dy: 0), CGRect(x: 100, y: 50, width: 801, height: 600), nil] {
            #expect(throws: Words.self) { try shown.point(at, now: now) }
        }
    }

    @Test func aPlaceOutsideOrOfAnotherPictureIsRefused() {
        for at in [At(x: 1568, y: 5, width: 1568, height: 1176), At(x: 5, y: -1, width: 1568, height: 1176), At(x: 5, y: 5, width: 800, height: 600)] {
            #expect(throws: Words.self) { try shown.point(at, now: shown.frame) }
        }
    }
}

/// A place of a picture, once the page has been laid out anew.
struct StoodTests {
    private let button = Node(app: 1)
    private let list = Node(app: 2)
    private let veil = Node(app: 3)
    private let at = CGPoint(x: 50, y: 50)
    private func thing(_ node: Node, _ name: String, y: CGFloat = 40, height: CGFloat = 20) -> Stood.Thing {
        Stood.Thing(node: node, role: "AXButton", name: name, frame: CGRect(x: 0, y: y, width: 100, height: height))
    }

    private var stood: Stood { Stood([thing(list, "All", y: 0, height: 300), thing(button, "Send")]) }
    private func isMoved(_ frames: [Node: CGRect], top: [Stood.Thing]) -> Bool { stood.isMoved(at: at, now: { frames[$0] }, top: { top }) }

    @Test func whatStandsWhereItStoodIsPressed() {
        let (send, all) = (thing(button, "Send"), thing(list, "All", y: 0, height: 300))
        #expect(!isMoved([button: send.frame, list: all.frame], top: [send, all]))
        // Drawn anew in its place.
        #expect(!isMoved([list: all.frame], top: [thing(veil, "Send"), all]))
        #expect(!Stood([]).isMoved(at: at, now: { _ in nil }, top: { [] }))
    }

    @Test func whatMovedOrWentOrIsCoveredIsNot() {
        let all = thing(list, "All", y: 0, height: 300)
        #expect(isMoved([button: thing(button, "Send", y: 100).frame, list: all.frame], top: [all]))
        #expect(isMoved([list: all.frame], top: [thing(veil, "Delete"), all]))
        #expect(isMoved([button: thing(button, "Send").frame, list: all.frame], top: [thing(veil, "Wait", y: 0, height: 900)]))
    }
}

/// Where a browser's window has its page.
struct PageTests {
    private final class Part {
        let role: String
        let kids: [Part]
        init(_ role: String, _ kids: [Part] = []) { (self.role, self.kids) = (role, kids) }
    }
    private let page = Part("AXWebArea")
    private func found(in root: Part) -> Bool { Round.page(in: root, role: \.role, kids: \.kids) === page }

    @Test func itIsFoundBesideTheTabsAndInTheirGroup() {
        let tabs = Part("AXTabGroup", (0..<40).map { _ in Part("AXRadioButton") })
        #expect(found(in: Part("AXWindow", [Part("AXGroup", [tabs, Part("AXToolbar"), Part("AXGroup", [page])])])))
        let pane = Part("AXGroup", [Part("AXGroup", [Part("AXScrollArea", [page])])])
        #expect(found(in: Part("AXWindow", [Part("AXSplitGroup", [Part("AXTabGroup", [pane])]), Part("AXToolbar"), tabs])))
        // A list as long as somebody's history is no place for one.
        #expect(!found(in: Part("AXWindow", [Part("AXTable", [page])])))
    }
}

/// What a page draws over itself, by the way from the focus out to the page.
struct DrawnTests {
    private let page = Drawn.Step(role: "AXWebArea")
    private let group = Drawn.Step(role: "AXGroup")
    private let menu = Drawn.Step(role: "AXMenu")

    @Test func theOutermostOverThePageIsTold() {
        let dialog = Drawn.Step(role: "AXGroup", isDialog: true)
        #expect(Drawn.outermost(of: [group, menu, group, page]) == 1)
        #expect(Drawn.outermost(of: [group, menu, dialog, group, page, dialog]) == 2)
        #expect(Drawn.outermost(of: [group, page]) == nil)
        // One that is shut, and one of an app that has no page.
        #expect(Drawn.outermost(of: [Drawn.Step(role: "AXMenu", height: 0), page]) == nil)
        #expect(Drawn.outermost(of: [menu, Drawn.Step(role: "AXWindow")]) == nil)
    }

    @Test func aCommandOfAPagesMenuIsPressedWhileItIsSeen() {
        let round = ["AXMenuItem", "AXMenu", "AXGroup", "AXWebArea", "AXGroup", "AXWindow"]
        #expect(!Hand.isShut(in: round, height: 28) && Hand.isShut(in: round, height: 0))
        // One of the system's is there only while its own window is; one with no menu round it is a window's.
        #expect(Hand.isShut(in: ["AXMenuItem", "AXMenu", "AXButton", "AXWindow"], height: 22))
        #expect(!Hand.isShut(in: ["AXMenuItem", "AXGroup", "AXWindow"], height: 22))
    }
}

struct WantedTests {
    private func button(_ name: String, value: String? = nil) -> Item { Item(role: "button", name: name, value: value, ref: "e1") }

    @Test func aShortNameAValueAndWordsAreFoundInAnyCase() {
        let wanted = Wanted("light")
        #expect(wanted.isSaid(in: [Item(kids: [button("Auto"), button("Light")])]))
        #expect(wanted.isSaid(in: [button("Appearance", value: "Light")]))
        #expect(wanted.isSaid(in: [Item(role: "text", name: "Twilight begins")]))
        #expect(!wanted.isSaid(in: [button("Dark")]) && !Wanted(" ").isSaid(in: [button("Light")]))
    }

    /// An app may cut one line into several.
    @Test func wordsAreFoundAcrossTheThingsThatSayThem() {
        let line = Item(kids: [Item(role: "text", name: "3 files"), Item(role: "text", name: "copied\nto Desktop")])
        #expect(Wanted("Files copied to desktop").isSaid(in: [line]))
    }
}

/// A menu that remembers which of its parts were opened.
private final class Menu: Entry {
    let title: String
    private let kids: [Menu]
    private(set) var opened = false

    init(_ title: String, _ kids: [Menu] = []) { (self.title, self.kids) = (title, kids) }

    var under: [Menu] {
        opened = true
        return kids
    }
}

struct MenuTests {
    private let file = Menu("File", [Menu("Open…"), Menu("Export", [Menu("PDF…"), Menu("Text…")])])
    private let edit = Menu("Edit", [Menu("Find", [Menu("Find Next")])])

    @Test func onlyTheMenusOfThePathAreOpened() throws {
        let (lines, path) = try Commands.led(by: ["file", "Export", "PDF..."], from: [file, edit])
        #expect(lines.map(\.title) == ["PDF…", "Text…"] && path == ["File", "Export"])
        #expect(file.opened && !edit.opened)
    }

    /// The closest are told of the menu it stopped at.
    @Test func aCommandThatIsNotThereLeavesItsNeighbours() throws {
        let (lines, path) = try Commands.led(by: ["File", "Save"], from: [file, edit])
        #expect(lines.map(\.title) == ["Open…", "Export"] && path == ["File"])
        #expect(throws: Words("the menu has no \"View\"; it has: File, Edit")) { try Commands.led(by: ["View", "Zoom"], from: [file, edit]) }
    }
}

struct BarTests {
    /// Their icons, menus and windows are not told of, nor is what the system asks a password with.
    @Test func passwordManagersAndQuestionsForAPasswordAreLeftAlone() {
        for id in ["com.1password.1password", "com.1password.1password-launcher", "com.bitwarden.desktop", "com.apple.Passwords",
                   "com.apple.Passwords.MenuBarExtra", "com.apple.SecurityAgent", "com.nordsec.nordpass", "com.keepersecurity.passwordmanager",
                   "com.sibersystems.RoboFormMac", "io.ente.auth.mac", "com.hicknhacksoftware.MacPass"] {
            #expect(Field.secret(id), "\(id)")
        }
        // The system asks the person there whether an app may do something, and an agent would say yes to itself.
        for id in ["com.apple.UserNotificationCenter", "com.apple.coreservices.uiagent"] { #expect(Field.secret(id), "\(id)") }
        #expect(!Field.secret("com.apple.Terminal") && !Field.secret("com.apple.controlcenter") && !Field.secret("com.apple.mail") && !Field.secret(""))
    }

    @Test func whatFloatsIsAboveTheWindowsAndNoPartOfTheBarItself() {
        let frame = CGRect(x: 0, y: 0, width: 300, height: 400)
        let all = [(1, 0), (2, 24), (3, 25), (4, 101), (5, 23)].map { Window(id: 1, owner: $0.0, layer: $0.1, frame: frame) }
        #expect(Bar.floats(all).keys.sorted() == [4, 5])
    }
}

/// A list that draws only what is near, opened where a row of it would stand.
struct OrderTests {
    private let items = (40 ..< 48).map { "Item \($0)" }

    @Test func aListInOrderSaysWhichWayARowIs() throws {
        let order = try #require(Order(items))
        #expect(order.way(to: "item 43", among: items) == .here(3) && order.way(to: "Item 8432", among: items) == .after)
        #expect(order.way(to: "Item 9", among: items) == .before && order.way(to: "8432", among: items) == .after)
        #expect(order.way(to: "Item 45b", among: items) == .missing)
        let names = ["Zoe | 1", "Yan | 7", "Mia | 3", "Bob | 9", "Ada | 2"]
        #expect(Order(names)?.way(to: "Xi", among: Array(names.prefix(2))) == .after)
    }

    @Test func rowsWithNumbersSayHowFarARowIs() {
        #expect(Order.count(to: "Item 8432", among: items) == 8392 && Order.count(to: "4", among: ["10 a", "8 b", "6 c"]) == 3)
        #expect(Order.count(to: "Item 9", among: ["a 1", "b 2", "c 4"]) == nil && Order.count(to: "Zoe", among: items) == nil)
    }

    @Test func rowsInNoOrderAreGoneThrough() {
        #expect(Order(["b", "a", "c", "e", "d"]) == nil && Order(["a", "b"]) == nil && Order(["a", "a", "a", "a", "a"]) == nil)
    }

    @Test func aPartOfANumberIsNotTheRow() {
        #expect(Order.place(of: "Item 84", in: ["Item 8432", "Item 84"]) == 1 && Order.place(of: "Item 84", in: ["Item 8432"]) == nil)
        #expect(Order.place(of: "ada", in: ["Bob", "Lovelace, Ada (London)"]) == 1)
    }

    @Test func aListIsAPaneWhereWhatStandsInItReachesOut() {
        let list = CGRect(x: 0, y: 100, width: 200, height: 120)
        let rows = (0 ..< 8).map { CGRect(x: 0, y: 100 + CGFloat($0) * 20, width: 200, height: 20) }
        #expect(Pane.reaches(out: list, rows) && !Pane.reaches(out: list, Array(rows.prefix(6))))
        #expect(!Pane.reaches(out: CGRect(x: 0, y: 100, width: 200, height: 20), rows))
        // A browser that cuts its rows off at the edge tells of the next ones flat on it.
        let cut = Array(rows.prefix(6)) + [CGRect(x: 0, y: 220, width: 41, height: 0)]
        #expect(Pane.reaches(out: list, cut) && !Pane.reaches(out: list, cut, isCut: true) && !Pane.reaches(out: list, Array(rows.prefix(6)) + [CGRect(x: 0, y: 160, width: 41, height: 0)]))
    }
}

struct EdgeTests {
    private let one = CGRect(x: 0, y: 0, width: 1500, height: 900)
    private let two = CGRect(x: 1500, y: 0, width: 1000, height: 800)

    @Test func anEdgeIsTheLastPointOfItsScreen() {
        #expect(Edge.bottom.place(on: one).point == CGPoint(x: 750, y: 899) && Edge.right.place(on: two).point == CGPoint(x: 2499, y: 400))
        #expect(Edge(rawValue: "top left")?.place(on: two).point == CGPoint(x: 1500, y: 0))
        #expect(Edge.bottom.place(on: one).way == CGVector(dx: 0, dy: 4) && Edge.topRight.place(on: one).way == CGVector(dx: 4, dy: -4))
    }

    @Test func aHiddenDockStandsPastTheEdge() {
        #expect(!Dock.isOut(CGRect(x: 51, y: 900, width: 1410, height: 81), on: [one, two]))
        #expect(Dock.isOut(CGRect(x: 51, y: 809, width: 1410, height: 81), on: [one, two]))
        #expect(!Dock.isOut(CGRect(x: 51, y: 870, width: 1410, height: 81), on: [one, two]))
        #expect(Dock.edge(of: CGRect(x: 51, y: 900, width: 1410, height: 81), on: [one]) == .bottom)
        #expect(Dock.edge(of: CGRect(x: -80, y: 50, width: 80, height: 700), on: [one]) == .left)
        #expect(Dock.edge(of: CGRect(x: 1500, y: 50, width: 80, height: 700), on: [one]) == .right)
    }
}

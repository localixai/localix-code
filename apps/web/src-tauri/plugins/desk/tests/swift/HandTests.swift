// What is worked out as a number is set, a file is named and what is chosen is told: without an app.
import Foundation
import Testing
@testable import LocalixDesk

struct HandTests {
    /// A slider that goes by tenths from where it stood, as the brightness of a screen does.
    @MainActor private func steps(to want: Double, from start: Double, by size: Double = 0.1, most: Double = 1) async -> (end: Double, at: Double) {
        var at = start
        let end = await Hand.nearest(to: want, from: start) { from, up in
            at = min(most, max(0, at + (up ? size : -size)))
            return at == from ? nil : at
        }
        return (end, at)
    }

    @MainActor @Test func aSliderIsLeftWhereItIsNearest() async {
        let passed = await steps(to: 0.6, from: 0.485)
        #expect(abs(passed.end - 0.585) < 1e-9 && abs(passed.at - passed.end) < 1e-9)
        let near = await steps(to: 0.5, from: 0.485)
        #expect(abs(near.at - 0.485) < 1e-9 && abs(near.end - near.at) < 1e-9)
        let down = await steps(to: 2, from: 9, by: 1, most: 10)
        #expect(down.end == 2 && down.at == 2)
        let past = await steps(to: 5, from: 0.5, by: 0.25)
        #expect(past.end == 1 && past.at == 1)
        let stuck = await Hand.nearest(to: 1, from: 0.2) { _, _ in nil }
        #expect(stuck == 0.2)
    }

    /// The buttons of a calculator take no text, and what a page draws may.
    @Test func aTextGoesOnlyWhereAFieldMayTakeIt() {
        #expect(Hand.takesText(in: ["AXTextArea", "AXWindow"], settable: false))
        #expect(Hand.takesText(in: ["AXGroup", "AXWebArea", "AXWindow"], settable: false))
        #expect(Hand.takesText(in: ["AXCell"], settable: true))
        #expect(!Hand.takesText(in: ["AXGroup", "AXWindow"], settable: false))
        #expect(!Hand.takesText(in: ["AXButton", "AXWindow"], settable: false))
    }

    /// What a field shows is no proof: the file's address is.
    @Test func aFileIsCalledByItsAddress() {
        let file = URL(fileURLWithPath: "/tmp/one/note.txt")
        #expect(Hand.isCalled(file, "note.txt", shown: "note.txt"))
        #expect(!Hand.isCalled(file, "new.txt", shown: "new.txt") && !Hand.isCalled(file, "note", shown: "note.txt"))
        // Its ending is kept from sight.
        #expect(Hand.isCalled(file, "note", shown: "note"))
        #expect(Hand.isCalled(URL(fileURLWithPath: "/tmp/a:b"), "a/b", shown: "a/b"))
        #expect(Hand.isCalled(URL(fileURLWithPath: "/tmp/\u{438}\u{306}.txt"), "\u{439}.txt", shown: ""))
    }

    @Test func ofWhatIsChosenTheFirstNamesAreTold() {
        let some = Chosen(names: ["a\n.txt", "", "b", "c", "d"], count: 9)
        #expect(some.names == ["a .txt", "b", "c"] && some.count == 9)
        #expect(Chosen() == Chosen(names: [], count: 0))
        // As many others are others, though the first are the same.
        #expect(Chosen(names: ["a", "b", "c", "d"], count: 4) != Chosen(names: ["a", "b", "c", "e"], count: 4))
        #expect(Chosen(names: ["a"], count: 1) != Chosen(names: ["a"], count: 2))
    }

    /// The person is asked about a choice by its words, so that none is pressed by a part of them unsaid.
    @Test func aChoiceThatIsPressedIsToldByItsWholeName() {
        #expect(Hand.isToTell("Delete Conversation", wanted: "Conversation", asked: false, isCommand: false))
        #expect(!Hand.isToTell("Copy Link", wanted: "copy  link", asked: false, isCommand: false))
        #expect(Hand.isToTell("Delete", wanted: "Delete", asked: false, isCommand: true))
        #expect(!Hand.isToTell("Delete", wanted: "Delete", asked: true, isCommand: true))
    }

    /// A phone number is shown in brackets, and that is what was asked for.
    @Test func whatAFieldShowsIsToldFromWhatItWasGiven() {
        #expect(Hand.Showing("line one\nline two", of: "line one\nline two\n") == .it)
        let phone = Hand.Showing("(912) 345-6789", of: "9123456789")
        #expect(phone.isTaken && phone.said == "It shows \"(912) 345-6789\".")
        #expect(Hand.Showing("ABC-1", of: "abc1").isTaken)
        for (shown, text) in [("1234", "12345"), ("", "abc"), ("12", "21"), ("!", "?")] { #expect(!Hand.Showing(shown, of: text).isTaken, "\(shown)") }
    }

    @Test func whatLiesOverAControlTakesThePressOfAPersonWhereThePageSaysSo() {
        let (page, box) = ([Hand.Step(role: "AXWebArea"), Hand.Step(role: "AXWindow")], Hand.Step(role: "AXGroup"))
        #expect(Hand.isCover([box] + page, of: [box, box] + page, isDressed: false))
        // Its own drawing of a box, or the hint in a field.
        #expect(!Hand.isCover([box] + page, of: [box, box] + page, isDressed: true))
        // An app says what is drawn there, and not what a press goes to.
        #expect(!Hand.isCover([Hand.Step(role: "AXStaticText"), Hand.Step(role: "AXWindow")], of: [box, Hand.Step(role: "AXWindow")], isDressed: false))
        // A question over it is another thing.
        let sheet = [box, Hand.Step(role: "AXSheet", isDialog: true), Hand.Step(role: "AXWindow")]
        #expect(Hand.isCover(sheet, of: [box, Hand.Step(role: "AXWindow")], isDressed: true) && !Hand.isCover(sheet, of: sheet, isDressed: true))
    }

    @Test func aNumberHasItsPlaceOnTheTrack() {
        let flat = CGRect(x: 100, y: 10, width: 120, height: 20), tall = CGRect(x: 0, y: 100, width: 20, height: 120)
        #expect(Hand.place(of: 73, from: 0, to: 100, on: flat) == CGPoint(x: 183, y: 20))
        // Up is more.
        #expect(Hand.place(of: 0, from: 0, to: 1, on: tall) == CGPoint(x: 10, y: 210) && Hand.place(of: 5, from: 0, to: 1, on: tall) == CGPoint(x: 10, y: 110))
        #expect(Hand.place(of: 5, from: 1, to: 1, on: flat) == nil && Hand.place(of: 0, from: 0, to: 1, on: .zero) == nil)
    }

    @Test func aDateIsTypedInTheOrderOfItsParts() throws {
        let date = try #require(Hand.date("2027-02-08T18:05"))
        let day = try #require(Parts(widths: [21, 20, 38]))
        #expect(day.typed(date, isDayFirst: true) == ["08", "02", "2027"] && day.typed(date, isDayFirst: false) == ["02", "08", "2027"])
        #expect(day.shown(date) == "2027-02-08")
        #expect(Parts(widths: [38, 20, 21])?.typed(date, isDayFirst: false) == ["2027", "02", "08"])
        #expect(Parts(widths: [16, 17, 31, 17, 17])?.typed(date, isDayFirst: true) == ["08", "02", "2027", "18", "05"])
        #expect(day.told([29, 2, 2028], isDayFirst: true) == "2028-02-29" && day.told([2, 29, 2028], isDayFirst: false) == "2028-02-29")
        #expect(Parts(widths: [38, 20, 21])?.told([2028, 2, 29], isDayFirst: false) == "2028-02-29")
        #expect(Parts(widths: [18, 18, 35, 19, 19, 19])?.told([4, 3, 2027, 9, 5, 2], isDayFirst: true) == "2027-03-04T21:05")
        #expect(Parts(widths: [17, 17])?.told([0, 30], isDayFirst: true) == "00:30")
        #expect(Parts(widths: [19, 19, 19], most: [12, 59, 2])?.told([12, 0, 1], isDayFirst: true) == "00:00")
        // Empty, a month is as wide as its two letters: the year is the one that goes past any day.
        #expect(Parts(widths: [17, 26, 32], most: [31, 12, 275_760])?.typed(date, isDayFirst: true) == ["08", "02", "2027"])
        #expect(Parts(widths: [17, 26, 32], isDate: true)?.year == 2 && Parts(widths: [17, 26, 32])?.year == nil)
        #expect(Parts(widths: [19, 19, 19], most: [12, 59, 2])?.year == nil)
        #expect(Parts(widths: [17, 17, 31], most: [3.4e38, 3.4e38, 3.4e38])?.year == 2)
        let clock = try #require(Parts(widths: [17, 17, 20]))
        #expect(!clock.hasDay && clock.typed(date, isDayFirst: true) == ["06", "05", "p"] && clock.shown(date) == "18:05")
        #expect(Parts(widths: [17, 17])?.typed(try #require(Hand.date("00:30")), isDayFirst: true) == ["00", "30"])
        // A day of summer told by the clock of winter, and the other way round, is the same day.
        #expect(day.shown(date.addingTimeInterval(3600 - 18 * 3600 - 300)) == "2027-02-08" && day.shown(date.addingTimeInterval(-19 * 3600 - 300)) == "2027-02-08")
        #expect(Parts(widths: []) == nil && Parts(widths: [17]) == nil)
    }
}

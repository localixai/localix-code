// When an app is done with what was asked of it, by what it told and when: no app, and a clock of the test's own.
import Testing
@testable import LocalixDesk

private let start = ContinuousClock.now
private func at(_ ms: Int) -> ContinuousClock.Instant { start + .milliseconds(ms) }
private let field = Hush.Source(change: "AXValueChanged", of: 1)
private let focus = Hush.Source(change: "AXFocusedUIElementChanged", of: 1)
private let clock = Hush.Source(change: "AXValueChanged", of: 2)

struct HushTests {
    @Test func anAppThatReactsIsWaitedForUntilItIsStill() {
        var hush = Hush()
        hush.begins(at(0))
        hush.heard(field, at(30))
        hush.heard(field, at(120))
        #expect(!hush.isStill(at(269), done: at(10)) && hush.isStill(at(270), done: at(10)))
    }

    /// What it told while it was still being pressed is its reaction, and is not waited for again.
    @Test func aReactionWithinThePressCounts() {
        var hush = Hush()
        hush.begins(at(0))
        hush.heard(field, at(20))
        #expect(hush.isStill(at(200), done: at(200)))
    }

    @Test func oneThatTellsNothingIsGivenAMoment() {
        var hush = Hush()
        hush.begins(at(0))
        #expect(!hush.isStill(at(249), done: at(50)) && hush.isStill(at(250), done: at(50)))
    }

    /// Text alone brings no other page: the next step comes sooner, and what is read whole still waits for all of it.
    @Test func textIsWaitedForUntilItIsTaken() {
        var hush = Hush()
        hush.begins(at(0))
        #expect(!hush.isStill(at(89), done: at(10), writes: true) && hush.isStill(at(90), done: at(10), writes: true))
        hush.heard(field, at(60))
        #expect(!hush.isStill(at(109), done: at(10), writes: true) && hush.isStill(at(110), done: at(10), writes: true))
        #expect(!hush.isStill(at(209), done: at(10)) && hush.isStill(at(210), done: at(10)))
    }

    @Test func aClockThatRanBeforeHoldsNobody() {
        var hush = Hush()
        for tick in 0 ..< 10 { hush.heard(clock, at(tick * 100)) }
        hush.begins(at(1000))
        for tick in 10 ..< 20 { hush.heard(clock, at(tick * 100)) }
        #expect(hush.isStill(at(1200), done: at(1000)))
        // Another control of the same app is its reaction all the same.
        hush.heard(field, at(1250))
        #expect(!hush.isStill(at(1300), done: at(1000)) && hush.isStill(at(1400), done: at(1000)))
    }

    /// One change is no noise, and noise that has ended is none.
    @Test func whatOnlyChangedOnceOrLongAgoIsHeard() {
        for (ticks, begins) in [([900], 1000), ([0, 100, 200], 3000)] {
            var hush = Hush()
            for tick in ticks { hush.heard(clock, at(tick)) }
            hush.begins(at(begins))
            hush.heard(clock, at(begins + 100))
            #expect(!hush.isStill(at(begins + 210), done: at(begins)))
        }
    }

    /// The reaction to one act is no noise for the next.
    @Test func whatIsToldWithinAnActIsNoNoiseAfterIt() {
        var hush = Hush()
        hush.begins(at(0))
        for tick in 1 ..< 5 { hush.heard(field, at(tick * 20)) }
        hush.ends()
        hush.begins(at(300))
        hush.heard(field, at(320))
        #expect(!hush.isStill(at(400), done: at(300)))
    }

    /// Another program may draw the page a press leads to, some time after the app's last word.
    @Test func whatIsReadWholeWaitsForThePageThatAnotherProgramDraws() {
        var hush = Hush()
        hush.begins(at(0))
        hush.heard(field, at(50))
        hush.ends()
        hush.goesOn()
        #expect(!hush.isRested(at(399), done: at(10)) && hush.isRested(at(400), done: at(10)))
        hush.heard(field, at(320))
        #expect(!hush.isRested(at(669), done: at(10)) && hush.isRested(at(670), done: at(10)))
    }

    /// A sheet may open with no word: its window is there all the same.
    @Test func aWindowThatCameIsAReaction() {
        var hush = Hush()
        hush.begins(at(0))
        hush.changed(at(200))
        #expect(!hush.isStill(at(300), done: at(0)) && hush.isStill(at(350), done: at(0)))
        // The next step goes on in it, and who reads it waits for what is still being drawn there.
        #expect(!hush.hasBegun(at(249), done: at(0)) && hush.hasBegun(at(250), done: at(0)))
        #expect(!hush.isRested(at(549), done: at(0), inPage: false) && hush.isRested(at(550), done: at(0), inPage: false))
    }

    /// The first word of what came is enough for a step that finds its control by itself.
    @Test func aPressThatCameToSomethingHoldsTheNextStepNoLonger() {
        var hush = Hush()
        hush.begins(at(0))
        hush.heard(field, at(20))
        #expect(!hush.hasBegun(at(69), done: at(5)) && hush.hasBegun(at(70), done: at(5)))
        // What reads all of it, or types wherever the keys are, waits as long as ever.
        #expect(!hush.isStill(at(169), done: at(5)) && hush.isStill(at(170), done: at(5)))
    }

    /// A press moves the focus whatever comes of it, and an app may be slow to say a word.
    @Test func whereTheFocusIsSaysNothingOfWhatAPressCameTo() {
        var hush = Hush()
        hush.begins(at(0))
        #expect(!hush.hasBegun(at(199), done: at(0)) && hush.hasBegun(at(200), done: at(0)))
        hush.heard(focus, at(10))
        #expect(!hush.hasBegun(at(159), done: at(0)) && hush.hasBegun(at(160), done: at(0)))
    }

    /// A spinner that one press started is no reaction to the next.
    @Test func whatGoesOnLongAfterAnActWasLeftIsNoise() {
        var hush = Hush()
        hush.begins(at(0))
        hush.heard(clock, at(20))
        hush.isLeft(at(70))
        for tick in 1 ..< 60 { hush.heard(clock, at(20 + tick * 100)) }
        hush.begins(at(6000))
        hush.heard(clock, at(6020))
        #expect(!hush.hasBegun(at(6199), done: at(6000)) && hush.hasBegun(at(6200), done: at(6000)))
    }

    /// Calculator shows its sum and says so: there is nothing more to come.
    @Test func aWindowThatSaidWhatCameIsReadSooner() {
        var hush = Hush()
        hush.begins(at(0))
        hush.heard(field, at(20))
        #expect(!hush.isRested(at(169), done: at(5), inPage: false) && hush.isRested(at(170), done: at(5), inPage: false))
        // A script of a page may bring more, and nobody tells.
        #expect(!hush.isRested(at(369), done: at(5), inPage: true) && hush.isRested(at(370), done: at(5), inPage: true))
        hush.heard(Hush.Source(change: "AXLoadComplete", of: 3), at(100))
        #expect(hush.isRested(at(250), done: at(5), inPage: true))
    }

    /// System Settings takes the old page away first, and the new one comes some 170 to 280 later.
    @Test func aPageThatWasTakenAwayIsWaitedForUntilAnotherIsThere() {
        var hush = Hush()
        hush.begins(at(0))
        hush.heard(Hush.Source(change: "AXUIElementDestroyed", of: 5), at(130))
        hush.heard(field, at(150))
        #expect(!hush.isRested(at(340), done: at(5), inPage: false))
        hush.heard(Hush.Source(change: "AXTitleChanged", of: 6), at(340))
        #expect(!hush.isRested(at(489), done: at(5), inPage: false) && hush.isRested(at(490), done: at(5), inPage: false))
        // One that told nothing may be the shell of such a page.
        var silent = Hush()
        silent.begins(at(0))
        #expect(!silent.isRested(at(349), done: at(0), inPage: false) && silent.isRested(at(350), done: at(0), inPage: false))
    }

    /// The old page is gone, and the first of a program that is only starting comes a second later: with the window's new name.
    @Test func aPageOfSystemSettingsIsThereAsTheWindowIsCalledByIt() {
        var hush = Hush(isOfPrograms: true)
        hush.begins(at(0))
        hush.heard(Hush.Source(change: "AXSelectedRowsChanged", of: 4), at(2))
        hush.heard(Hush.Source(change: "AXUIElementDestroyed", of: 5), at(110))
        #expect(!hush.isRested(at(1073), done: at(5), inPage: false))
        hush.heard(Hush.Source(change: "AXTitleChanged", of: 6), at(1073))
        #expect(!hush.isRested(at(1222), done: at(5), inPage: false) && hush.isRested(at(1223), done: at(5), inPage: false))
        // Of any other app a row that is chosen is no page.
        var other = Hush()
        other.begins(at(0))
        other.heard(Hush.Source(change: "AXSelectedRowsChanged", of: 4), at(2))
        #expect(!other.isRested(at(351), done: at(5), inPage: false) && other.isRested(at(352), done: at(5), inPage: false))
    }
}

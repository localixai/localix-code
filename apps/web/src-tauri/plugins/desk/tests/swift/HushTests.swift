// When an app is done with what was asked of it, by what it told and when: no app, and a clock of the test's own.
import Testing
@testable import LocalixDesk

private let start = ContinuousClock.now
private func at(_ ms: Int) -> ContinuousClock.Instant { start + .milliseconds(ms) }
private let field = Hush.Source(change: "AXValueChanged", of: 1)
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
    }
}

// When an app has come to rest after something was done in it, by what it told of its changes and when. It asks nobody.
//
// The numbers: `still`, an app draws and lays out what one press leads to in turns that follow each other within some tens of
// milliseconds, and nobody sees a pause of 150. `silent`, what was always waited before and enough for a press to be
// heard: an app that tells nothing by then has nothing to tell, or never does. `most`, nobody waits longer for a page
// that keeps on changing. `rested`, a page of System Settings came 270 to 305 after the last word of the app that
// showed it (macOS 26), being drawn by another program: what is read whole after a press waits for so much. `coming`, one that is
// opened for the first time came up to 1150 after the old one was taken away, and the window is called by it in that very moment.
// `fresh`, a clock that shows its seconds tells once in each.
// `short`, what the next step waits after text put in at the caret, which brings no other page, and after a press that has come to
// something: that step finds its control anew by itself. What is read whole, or goes wherever the keys are, waits for all of it.
// Seen of presses on macOS 26: the first word comes 4 to 130 after one, the last 5 to 340, in TextEdit, Safari, Chrome, Calendar,
// Notes and System Settings; a page tells nothing of what a script of it brings later.
import ApplicationServices
import Foundation

@available(macOS 13, *)
struct Hush {
    typealias Instant = ContinuousClock.Instant

    /// What changed, and of which control.
    struct Source: Hashable {
        let change: String
        let of: Int
    }

    private static let still = Duration.milliseconds(150)
    private static let silent = Duration.milliseconds(200)
    private static let short = (still: Duration.milliseconds(50), silent: Duration.milliseconds(80))
    static let rested = Duration.milliseconds(350)
    private static let coming = Duration.milliseconds(1500)
    static let most = Duration.seconds(2)
    private static let fresh = Duration.milliseconds(1500)
    /// So many are kept in mind: a page that is drawn anew has other controls each time.
    private static let kept = 500

    /// The app is System Settings, each page of which is a program of its own.
    private let isOfPrograms: Bool

    init(isOfPrograms: Bool = false) { self.isOfPrograms = isOfPrograms }

    /// What was told while nothing was done: how often without a long pause, and when last.
    private var idle: [Source: (count: Int, last: Instant)] = [:]
    /// What changes by itself, as a clock or a spinner does, and says nothing of what was done.
    private var noise: Set<Source> = []
    private var acts = false
    /// What was done has been left before all of it had come: until then a change is of it still.
    private var until: Instant?
    private var last: Instant?
    /// What was told since something was done, but where the focus is: a press moves that whatever comes of it.
    private var came: Set<String> = []

    private static let focus = kAXFocusedUIElementChangedNotification
    /// The app has put something new in the window, or called it otherwise.
    private static let made: Set = [
        kAXCreatedNotification, kAXTitleChangedNotification, kAXWindowCreatedNotification, kAXSheetCreatedNotification, loaded,
    ]
    private static let loaded = "AXLoadComplete"
    /// Nobody told: it was looked at. Whether that is all of it is not known.
    private static let seen = "seen"

    /// Something is about to be done.
    mutating func begins(_ now: Instant) {
        idle = idle.filter { $0.value.last.duration(to: now) <= Self.fresh }
        noise = Set(idle.filter { $0.value.count > 1 }.keys)
        (acts, until, last, came) = (true, nil, nil, [])
    }

    mutating func ends() { (acts, until) = (false, nil) }

    /// The next step comes before all of it is there. What is told long after is of the app's own making again, or a spinner that was
    /// started by one act would be waited for in the next.
    mutating func isLeft(_ now: Instant) { until = now + Self.most }

    /// What was done may still come to something: what is told now is of it again.
    mutating func goesOn() { (acts, until) = (true, nil) }

    /// It has told nothing for longer than another program takes to draw a page in it; or for `still`, where the app has said that what
    /// was to come is there. `inPage`: it was done in a page, whose own scripts may bring more with no word of it.
    func isRested(_ now: Instant, done: Instant, inPage: Bool = true) -> Bool {
        // The row is chosen, and its page is still to come.
        if isOfPrograms, came.contains(kAXSelectedRowsChangedNotification), !isMade { return done.duration(to: now) >= Self.coming }
        return (last ?? done).duration(to: now) >= (isThere(inPage) ? Self.still : Self.rested)
    }

    /// Nothing was told since something was done, but where the focus is.
    var isIdle: Bool { came.isEmpty }

    private var isMade: Bool { !came.isDisjoint(with: Self.made) }

    /// A value was set and nothing was taken away, or there is something new. What was taken away with nothing in its place is a page
    /// whose next is still being drawn, and a row that was chosen may lead to one.
    private func isThere(_ inPage: Bool) -> Bool {
        if inPage { return came.contains(Self.loaded) }
        return isMade || (came.contains(kAXValueChangedNotification) && came.isDisjoint(with: Self.leading))
    }

    private static let leading: Set = [
        kAXUIElementDestroyedNotification, kAXSelectedRowsChangedNotification, kAXRowCountChangedNotification,
    ]

    mutating func heard(_ source: Source, _ now: Instant) {
        if let until, now > until { ends() }
        if acts, !noise.contains(source) {
            if source.change != Self.focus { came.insert(source.change) }
            return last = now
        }
        let before = idle[source].flatMap { $0.last.duration(to: now) <= Self.fresh ? $0.count : nil } ?? 0
        guard before > 0 || idle.count < Self.kept else { return idle.removeAll() }
        idle[source] = (before + 1, now)
    }

    /// A window came, went or moved, or the control shows that it was pressed, which not every app tells of.
    mutating func changed(_ now: Instant) {
        came.insert(Self.seen)
        last = now
    }

    /// The press came to something, and the next step may look for its control. One that came to nothing yet is waited for as before.
    func hasBegun(_ now: Instant, done: Instant) -> Bool {
        came.isEmpty ? isStill(now, done: done) : (last ?? done).duration(to: now) >= Self.short.still
    }

    /// `done`: when what was done had been done. What came of it before that counts too.
    /// `writes`: it was text alone, and nothing is read yet.
    func isStill(_ now: Instant, done: Instant, writes: Bool = false) -> Bool {
        let most = writes ? Self.short : (still: Self.still, silent: Self.silent)
        if let last { return last.duration(to: now) >= most.still }
        return done.duration(to: now) >= most.silent
    }
}

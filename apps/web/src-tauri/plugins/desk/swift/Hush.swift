// When an app has come to rest after something was done in it, by what it told of its changes and when. It asks nobody.
//
// The numbers: `still`, an app draws and lays out what one press leads to in turns that follow each other within some tens of
// milliseconds, and nobody sees a pause of 150. `silent`, what was always waited before and enough for a press to be
// heard: an app that tells nothing by then has nothing to tell, or never does. `most`, nobody waits longer for a page
// that keeps on changing. `rested`, a page of System Settings came 270 to 305 after the last word of the app that
// showed it (macOS 26), being drawn by another program: what is read whole after a press waits for so much. `fresh`, a clock that shows its seconds tells once in each.
// `written`, text put in at the caret brings no other page: the next step waits only until the app has taken it, and what is
// read whole after it for all of `still` or `silent`.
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
    private static let written = (still: Duration.milliseconds(50), silent: Duration.milliseconds(80))
    static let rested = Duration.milliseconds(350)
    static let most = Duration.seconds(2)
    private static let fresh = Duration.milliseconds(1500)
    /// So many are kept in mind: a page that is drawn anew has other controls each time.
    private static let kept = 500

    /// What was told while nothing was done: how often without a long pause, and when last.
    private var idle: [Source: (count: Int, last: Instant)] = [:]
    /// What changes by itself, as a clock or a spinner does, and says nothing of what was done.
    private var noise: Set<Source> = []
    private var acts = false
    private var last: Instant?

    /// Something is about to be done.
    mutating func begins(_ now: Instant) {
        idle = idle.filter { $0.value.last.duration(to: now) <= Self.fresh }
        noise = Set(idle.filter { $0.value.count > 1 }.keys)
        (acts, last) = (true, nil)
    }

    mutating func ends() { acts = false }

    /// What was done may still come to something: what is told now is of it again.
    mutating func goesOn() { acts = true }

    /// It has told nothing for longer than another program takes to draw a page in it.
    func isRested(_ now: Instant, done: Instant) -> Bool { (last ?? done).duration(to: now) >= Self.rested }

    mutating func heard(_ source: Source, _ now: Instant) {
        if acts, !noise.contains(source) { return last = now }
        let before = idle[source].flatMap { $0.last.duration(to: now) <= Self.fresh ? $0.count : nil } ?? 0
        guard before > 0 || idle.count < Self.kept else { return idle.removeAll() }
        idle[source] = (before + 1, now)
    }

    /// A window came, went or moved, which not every app tells of.
    mutating func changed(_ now: Instant) { last = now }

    /// `done`: when what was done had been done. What came of it before that counts too.
    /// `writes`: it was text alone, and nothing is read yet.
    func isStill(_ now: Instant, done: Instant, writes: Bool = false) -> Bool {
        let most = writes ? Self.written : (still: Self.still, silent: Self.silent)
        if let last { return last.duration(to: now) >= most.still }
        return done.duration(to: now) >= most.silent
    }
}

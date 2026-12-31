// An answer that may take longer than a person waits for a window. Whoever asked is told in time what is known without it, and
// the whole, once it has come, waits for who asks again.
import Foundation

@available(macOS 13, *)
@MainActor
final class Soon<Answer: Sendable> {
    private var told: (@MainActor (Answer) -> Void)?
    private var whole: Task<Answer, Never>?
    /// Less than the whole was told, and nobody has heard the rest yet.
    private(set) var isEarly = false

    init(_ told: @escaping @MainActor (Answer) -> Void) { self.told = told }

    /// Tells `whole` as it comes.
    func tells(_ whole: Task<Answer, Never>) {
        self.whole = whole
        Task {
            let came = await whole.value
            if !isEarly { tell(came) }
        }
    }

    /// Something is known without the whole: where that has not come by `due` it tells `early`, at once if that is past, or,
    /// none, waits on.
    func tells(by due: ContinuousClock.Instant, early: @escaping @MainActor () async -> Answer?) {
        let waits = { [self] in told != nil && whole?.isCancelled == false }
        Task {
            try? await Task.sleep(until: due, clock: .continuous)
            guard waits(), let answer = await early(), waits() else { return }
            isEarly = true
            tell(answer)
        }
    }

    /// The whole, as it comes, for the first who asks again; none, it was told.
    func rest() async -> Answer? {
        guard isEarly, let whole else { return nil }
        let came = await whole.value
        guard isEarly else { return nil }
        isEarly = false
        return came
    }

    /// Waits until the whole is known.
    func settled() async { if isEarly { _ = await whole?.value } }

    func cancel() { whole?.cancel() }

    private func tell(_ answer: Answer) {
        let told = told
        self.told = nil
        told?(answer)
    }
}

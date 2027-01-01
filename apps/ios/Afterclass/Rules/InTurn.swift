// Work that waits for the work before it, for what iOS answers piece by piece (Buzz.swift).
// Only Foundation: apps/ios/Checks runs it without a phone.
import Foundation

@MainActor
final class InTurn {
    private var last: Task<Void, Never>?

    /// Starts once everything added before it is done. Its place is taken at once, so the order is the order of the calls.
    func add<Answer: Sendable>(_ work: @escaping @MainActor @Sendable () async -> Answer) -> Task<Answer, Never> {
        let before = last
        let now = Task { @MainActor in
            await before?.value
            return await work()
        }
        last = Task { _ = await now.value }
        return now
    }
}

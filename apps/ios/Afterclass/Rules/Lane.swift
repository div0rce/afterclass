// The strip the round back key stands in, over whatever scrolls under it (docs/IOS.md §1a).
import Foundation

enum Lane {
    /// The key is this wide and high, and this far from the edges of the screen.
    static let key: CGFloat = 52
    static let edge: CGFloat = 16
    /// What a screen keeps free at its own sides.
    static let margin: CGFloat = 16
    /// Between the key and what stands beside it.
    static let gap: CGFloat = 8

    /// How far a button in the middle of the screen comes in from the margins, the same at both sides, so the key never
    /// covers it: not at the end of a long list, and not where a short screen comes to rest halfway down.
    static let beside = edge + key + gap - margin
}

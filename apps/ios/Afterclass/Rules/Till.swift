// Buying one thing in the shop: two presses, and one key to the purchase however often it is pressed
// (`useBuying` in apps/web/src/platform/shop-tray.tsx). Only Foundation in here: apps/ios/Checks runs it.
import Foundation

struct Till: Equatable {
    enum Step: String { case look, sure, short, done }

    private(set) var step = Step.look
    private(set) var busy = false
    private(set) var error = ""
    /// How many tickets they are short.
    private(set) var missing = 0
    /// What they have once it is bought.
    private(set) var left = 0
    /// Names this purchase to the server, so a lost answer asked for again is never a second charge.
    private(set) var key = ""

    /// Whether an answer ends a purchase. No answer, or a fault at the server, may still have charged.
    static func settles(_ status: Int) -> Bool { (200 ..< 300).contains(status) || (400 ..< 500).contains(status) }

    /// The first press. True when there is nothing to ask: what is free is theirs at once.
    mutating func press(price: Int, tickets: Int) -> Bool {
        error = ""
        if price > tickets {
            missing = price - tickets
            step = .short
            return false
        }
        if price == 0 { return true }
        step = .sure
        return false
    }

    /// The press that spends. The key goes with the request.
    mutating func spend(new: @autoclosure () -> String) -> String {
        if key.isEmpty { key = new() }
        busy = true
        error = ""
        return key
    }

    mutating func bought(balance: Int) {
        busy = false
        key = ""
        left = balance
        step = .done
    }

    /// Refused, or not heard from. `reason`, `price` and `balance` are the server's own, when it said them.
    mutating func refused(_ status: Int, _ message: String, reason: String? = nil, price: Int? = nil, balance: Int? = nil) {
        busy = false
        let settled = Till.settles(status)
        if settled { key = "" }
        if reason == "insufficient", let price, let balance {
            missing = price - balance
            step = .short
        } else {
            error = message
            if settled { step = .look }
        }
    }

    /// Given up on before it was answered: the same key asks again.
    mutating func dropped() { busy = false }

    mutating func back() {
        error = ""
        step = .look
    }
}

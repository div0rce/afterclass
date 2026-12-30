// A body for the server whose fields are of several kinds. `nil` is sent as null, which takes a thing off;
// a field left out stays as it was.
enum Json: Encodable, Equatable, ExpressibleByStringLiteral, ExpressibleByBooleanLiteral, ExpressibleByIntegerLiteral, ExpressibleByNilLiteral, ExpressibleByDictionaryLiteral {
    case text(String), flag(Bool), number(Int), null
    case box([String: Json])

    init(stringLiteral value: String) { self = .text(value) }
    init(booleanLiteral value: Bool) { self = .flag(value) }
    init(integerLiteral value: Int) { self = .number(value) }
    init(nilLiteral: ()) { self = .null }
    init(dictionaryLiteral pairs: (String, Json)...) { self = .box(Dictionary(pairs) { _, last in last }) }
    /// The words, or null for none.
    init(_ words: String?) { self = words.map { .text($0) } ?? .null }

    func encode(to encoder: Encoder) throws {
        var one = encoder.singleValueContainer()
        switch self {
        case .text(let value): try one.encode(value)
        case .flag(let value): try one.encode(value)
        case .number(let value): try one.encode(value)
        case .null: try one.encodeNil()
        case .box(let value): try one.encode(value)
        }
    }
}

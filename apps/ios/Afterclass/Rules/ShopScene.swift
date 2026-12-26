// A shop's front as the site draws it (apps/web/src/platform/shop-art.tsx): `ShopScene.json` is that drawing,
// taken apart into outlines by native-deals.test.tsx. The food, the color and the name are the shop's own.
import Foundation

struct ShopScene: Decodable {
    struct Point: Equatable {
        let x, y: Double
    }
    enum Step: Equatable {
        case move(Point), line(Point), curve(Point, Point, Point), close
    }
    struct Outline: Decodable {
        /// "#rrggbb", or "shop" for the shop's own color. None when that part is not painted.
        let fill: String?
        let stroke: String?
        let width: Double
        let round: Bool
        let evenOdd: Bool
        let opacity: Double
        let steps: [Step]

        private enum Part: CodingKey { case d, fill, stroke, width, round, evenOdd, opacity }

        init(from decoder: Decoder) throws {
            let box = try decoder.container(keyedBy: Part.self)
            fill = try box.decodeIfPresent(String.self, forKey: .fill)
            stroke = try box.decodeIfPresent(String.self, forKey: .stroke)
            width = try box.decodeIfPresent(Double.self, forKey: .width) ?? 0
            round = try box.decodeIfPresent(Bool.self, forKey: .round) ?? false
            evenOdd = try box.decodeIfPresent(Bool.self, forKey: .evenOdd) ?? false
            opacity = try box.decodeIfPresent(Double.self, forKey: .opacity) ?? 1
            guard let read = Self.read(try box.decode(String.self, forKey: .d)) else {
                throw DecodingError.dataCorruptedError(forKey: .d, in: box, debugDescription: "not an outline")
            }
            steps = read
        }

        /// Only M, L, C and Z, all absolute: the site's own arcs and curves are worked out before they get here.
        private static func read(_ d: String) -> [Step]? {
            var parts = d.split(separator: " ")[...]
            var steps: [Step] = []
            func point() -> Point? {
                guard let x = parts.popFirst().flatMap({ Double($0) }), let y = parts.popFirst().flatMap({ Double($0) }) else { return nil }
                return Point(x: x, y: y)
            }
            while let letter = parts.popFirst() {
                switch letter {
                case "M": guard let to = point() else { return nil }; steps.append(.move(to))
                case "L": guard let to = point() else { return nil }; steps.append(.line(to))
                case "C": guard let a = point(), let b = point(), let to = point() else { return nil }; steps.append(.curve(a, b, to))
                case "Z": steps.append(.close)
                default: return nil
                }
            }
            return steps
        }
    }

    let width: Double
    let height: Double
    /// Drawn in this order: the window and the keeper, what the shop sells, then the awning, the sign and the counter.
    let behind: [Outline]
    let food: [String: [Outline]]
    let front: [Outline]
    /// The round patch on the awning, and the square its logo sits in.
    let patch: Outline
    let logo: [Double]

    func outlines(_ kind: String) -> [Outline] { behind + (food[kind] ?? food["shop"] ?? []) + front }

    /// A sign's name on one or two lines: a long name breaks at the space nearest its middle.
    static func sign(_ name: String) -> [String] {
        let text = Array(name.split(whereSeparator: \.isWhitespace).joined(separator: " "))
        let middle = Double(text.count) / 2
        let spaces = text.indices.filter { text[$0] == " " }
        guard text.count > 14, let cut = spaces.min(by: { abs(Double($0) - middle) < abs(Double($1) - middle) }) else { return [String(text)] }
        return [String(text[..<cut]), String(text[(cut + 1)...])]
    }
}

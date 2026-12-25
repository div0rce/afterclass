// A character from a photo, worked out on the phone (docs/CHARACTER.md §4a). This is handed the pixels of one
// small picture, with the face where the player put it, and answers with a few characters to pick from: the
// same steps as the site's (apps/web/src/platform/selfie-read.ts and selfie-fit.ts), held to them by CI.
// Nothing here can send or keep anything.
//
// It reads color and where the hair ends, and only that. It does not find, measure or recognise a face, and it
// never guesses an age, a gender or where anyone is from: what a photo cannot say plainly is left for the
// player to pick.
import Foundation

/// The picture that is read, and the oval in it that the player fits their face into: hairline to chin, ear to ear.
enum PhotoFrame {
    static let width = 180, height = 240
    static let x = 90.0, y = 112.0, rx = 42.0, ry = 56.0
}

// MARK: Fitting a photo behind the oval

/// Where a photo sits in the frame as the player drags and zooms it: its top left corner in the frame, and how
/// many frame points one of its own takes. The photo always covers the frame.
struct PhotoFit: Equatable {
    /// How far in a photo can be brought: a face across a room still fills the oval.
    static let closest = 6.0

    let width: Double
    let height: Double
    private(set) var x: Double
    private(set) var y: Double
    private(set) var scale: Double

    /// Opened: all the way out, in the middle. A phone held at arm's length puts a face about where the oval is.
    init(width: Double, height: Double) {
        self.width = width
        self.height = height
        scale = max(Double(PhotoFrame.width) / width, Double(PhotoFrame.height) / height)
        x = (Double(PhotoFrame.width) - width * scale) / 2
        y = (Double(PhotoFrame.height) - height * scale) / 2
        settle()
    }

    /// The scale at which the photo just covers the frame.
    var widest: Double { max(Double(PhotoFrame.width) / width, Double(PhotoFrame.height) / height) }

    private mutating func settle() {
        func held(_ at: Double, _ photo: Double, _ frame: Double) -> Double { min(0, max(frame - photo, at)) }
        scale = min(widest * Self.closest, max(widest, scale))
        x = held(x, width * scale, Double(PhotoFrame.width))
        y = held(y, height * scale, Double(PhotoFrame.height))
    }

    func moved(_ dx: Double, _ dy: Double) -> PhotoFit {
        var to = self
        to.x += dx
        to.y += dy
        to.settle()
        return to
    }

    /// Bigger or smaller around a point of the frame, which stays where it is: the middle of the oval, or between two fingers.
    func zoomed(to scale: Double, around at: (x: Double, y: Double) = (PhotoFrame.x, PhotoFrame.y)) -> PhotoFit {
        var to = self
        to.scale = min(widest * Self.closest, max(widest, scale))
        let by = to.scale / self.scale
        to.x = at.x - (at.x - x) * by
        to.y = at.y - (at.y - y) * by
        to.settle()
        return to
    }
}

// MARK: Reading it

/// Lightness, then green to red, then blue to yellow (CIELAB): distances in it are close to what an eye sees.
struct Lab {
    var l, a, b: Double

    init(_ l: Double, _ a: Double, _ b: Double) {
        self.l = l
        self.a = a
        self.b = b
    }

    init(red: UInt8, green: UInt8, blue: UInt8) {
        let (r, g, b) = (Self.linear[Int(red)], Self.linear[Int(green)], Self.linear[Int(blue)])
        func cube(_ t: Double) -> Double { t > 0.008856 ? cbrt(t) : 7.787 * t + 16 / 116 }
        let x = cube((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047)
        let y = cube(0.2126 * r + 0.7152 * g + 0.0722 * b)
        let z = cube((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883)
        self.init(116 * y - 16, 500 * (x - y), 200 * (y - z))
    }

    init(_ color: UInt32) {
        self.init(red: UInt8(color >> 16 & 0xFF), green: UInt8(color >> 8 & 0xFF), blue: UInt8(color & 0xFF))
    }

    private static let linear: [Double] = (0 ... 255).map { step in
        let c = Double(step) / 255
        return c <= 0.04045 ? c / 12.92 : pow((c + 0.055) / 1.055, 2.4)
    }

    /// How far apart two colors are. A photo's light is the least certain thing about it, so lightness counts for less.
    func apart(from other: Lab) -> Double {
        let (dl, da, db) = (0.75 * (l - other.l), a - other.a, b - other.b)
        return (dl * dl + da * da + db * db).squareRoot()
    }

    /// The place in a list of colors of the one nearest to this.
    func nearest(in colors: [String]) -> Int {
        let far = colors.map { apart(from: Lab(Paint.hex($0))) }
        return far.indices.min { far[$0] < far[$1] } ?? 0
    }
}

/// What was read off a photo, before it becomes people.
struct SelfieReading {
    /// How many people a photo gives to pick from.
    static let offered = 6

    let skin: Int
    /// How far down the hair comes and whether it curls: a key of `MakerBook.styles`.
    let hair: String
    let hairColor: Int
    let beard: String
    let glasses: Bool
    /// Cloth all round the face, and its color.
    let wrapped: Int?
    let topColor: Int

    /// `pixels`: four bytes to a pixel, red first, `PhotoFrame.width` by `PhotoFrame.height`.
    init(_ pixels: [UInt8], art: CharacterArt) {
        let photo = Photo(pixels: pixels)
        let skin = Self.middle(photo.colors(Self.cheeks) + photo.colors(Self.brow))
        let dark = skin.l // how much darker than the skin something is only means anything beside how dark the skin is
        let aboveAll = photo.colors(Self.above)
        let notSkin = aboveAll.filter { $0.apart(from: skin) >= 12 }
        let above = Self.middle(notSkin.isEmpty ? aboveAll : notSkin)
        let behind = Self.middle(photo.colors(Self.corners))
        // Nothing on the head: skin goes on past the hairline, or the wall starts there.
        let bare = Double(notSkin.count) < Double(aboveAll.count) * 0.4 || (above.apart(from: behind) < 7 && above.l > 35)

        let neck = photo.colors(Self.neck)
        let beside = photo.colors(Self.beside)
        wrapped = !bare && Self.share(neck, of: above, within: 14) > 0.6 && Self.share(beside, of: above, within: 14) > 0.6 ? above.nearest(in: art.cloth) : nil

        // A wall the color of the hair would read as hair, so then the hair is taken as short.
        let wall = above.apart(from: behind) < 14
        let sides = wall ? 0 : Self.share(beside, of: above, within: 16)
        let low = wall ? 0 : Self.share(photo.colors(Self.shoulders), of: above, within: 16)
        let length = sides < 0.4 ? "short" : low < 0.3 ? "middle" : "long"
        let curls = photo.busy(Self.above) > 5

        func shade(_ zone: Zone) -> Double { (dark - Self.middle(photo.colors(zone)).l) / max(20, dark) }
        let chin = shade(Self.chin)
        let jaw = shade(Self.jaw)

        // Frames cross the bridge of the nose as one dark line, where a face is otherwise at its lightest.
        var line = 0.0
        var v = Self.bridge.v.from
        while v < Self.bridge.v.to {
            line = max(line, shade(Zone(u: Self.bridge.u, v: (v, v))))
            v += 1 / PhotoFrame.ry
        }

        self.skin = skin.nearest(in: art.skin)
        hair = bare ? "none" : length + (curls ? "Curls" : "")
        hairColor = above.nearest(in: art.hair)
        beard = chin > 0.22 && jaw > 0.18 ? "Short beard" : chin > 0.22 ? "Goatee" : chin > 0.1 && jaw > 0.08 ? "Stubble" : "None"
        glasses = line > 0.4
        topColor = Self.middle(photo.colors(Self.chest)).nearest(in: art.cloth)
    }

    /// The people to pick from: the same colors on each, and a different guess at the hair. `now` gives the backdrop.
    func people(like now: Figure, _ rules: MakerRules) -> [String] {
        let book = rules.book
        let plain = Field.allCases.reduce(now) { $1 == .tile ? $0 : $0.with($1, 0) }
        let base = plain
            .with(.skin, skin)
            .with(.hairColor, hairColor)
            .with(.eyes, book.place(.eyes, "Tall"))
            .with(.eyeColor, book.place(.eyeColor, "Dark brown"))
            .with(.height, 1)
            .with(.beard, book.place(.beard, beard))
            .with(.glasses, glasses ? book.place(.glasses, "Round") : 0)
            .with(.topColor, topColor)
            .with(.bottomColor, 1)
        let styles = (book.styles[hair] ?? []).map { base.with(.hair, book.place(.hair, $0)).look }
        guard let wrapped else { return styles }
        // Long dark hair can read as cloth and cloth as hair, so both are offered, cloth first.
        let covered = book.wraps.map { base.with(.hat, book.place(.hat, $0)).with(.hatColor, wrapped).look }
        return Array((covered + styles).prefix(Self.offered))
    }

    // MARK: Parts of the picture

    /// Measured from the middle of the oval: 1 across is its side, 1 down is the chin. `both` takes the other side too.
    fileprivate struct Zone {
        let u: (from: Double, to: Double)
        let v: (from: Double, to: Double)
        var both = false
    }

    private static let cheeks = Zone(u: (0.25, 0.6), v: (0.02, 0.3), both: true)
    private static let brow = Zone(u: (-0.4, 0.4), v: (-0.72, -0.5))
    private static let bridge = Zone(u: (-0.08, 0.08), v: (-0.3, 0.08))
    private static let chin = Zone(u: (-0.3, 0.3), v: (0.74, 0.92))
    private static let jaw = Zone(u: (0.5, 0.68), v: (0.46, 0.64), both: true)
    private static let above = Zone(u: (-0.55, 0.55), v: (-1.3, -1.06))
    private static let beside = Zone(u: (1.1, 1.4), v: (0.35, 0.8), both: true)
    private static let shoulders = Zone(u: (0.95, 1.5), v: (1.15, 1.6), both: true)
    private static let neck = Zone(u: (-0.3, 0.3), v: (1.14, 1.34))
    private static let chest = Zone(u: (-0.6, 0.6), v: (1.85, 2.2))
    private static let corners = Zone(u: (1.5, 2.1), v: (-1.95, -1.6), both: true)

    /// The middle color of many: a glint, a stray hair or a mole does not move it.
    private static func middle(_ list: [Lab]) -> Lab {
        guard !list.isEmpty else { return Lab(0, 0, 0) }
        func at(_ channel: KeyPath<Lab, Double>) -> Double { list.map { $0[keyPath: channel] }.sorted()[list.count / 2] }
        return Lab(at(\.l), at(\.a), at(\.b))
    }

    private static func share(_ list: [Lab], of color: Lab, within: Double) -> Double {
        Double(list.filter { $0.apart(from: color) < within }.count) / Double(max(1, list.count))
    }

    private struct Photo {
        let pixels: [UInt8]

        private func color(_ x: Int, _ y: Int) -> Lab {
            let i = (y * PhotoFrame.width + x) * 4
            return Lab(red: pixels[i], green: pixels[i + 1], blue: pixels[i + 2])
        }

        /// To the nearest whole point, halves up, as the site rounds.
        private static func near(_ value: Double) -> Int { Int((value + 0.5).rounded(.down)) }
        private static func column(_ u: Double) -> Int { near(PhotoFrame.x + u * PhotoFrame.rx) }
        private static func row(_ v: Double) -> Int { near(PhotoFrame.y + v * PhotoFrame.ry) }

        func colors(_ zone: Zone) -> [Lab] {
            let rows = max(0, Self.row(zone.v.from)) ... min(PhotoFrame.height - 1, Self.row(zone.v.to))
            return (zone.both ? [1.0, -1.0] : [1.0]).flatMap { side -> [Lab] in
                let ends = [zone.u.from * side, zone.u.to * side].sorted()
                let columns = max(0, Self.column(ends[0])) ... min(PhotoFrame.width - 1, Self.column(ends[1]))
                return rows.flatMap { y in columns.map { color($0, y) } }
            }
        }

        /// How much a part goes light and dark both along and across, which curls do and straight hair does not.
        func busy(_ zone: Zone) -> Double {
            let (x0, x1) = (Self.column(zone.u.from), Self.column(zone.u.to))
            let (y0, y1) = (max(0, Self.row(zone.v.from)), Self.row(zone.v.to))
            var across = 0.0, along = 0.0, count = 0.0
            for y in y0 ... y1 where y + 3 <= y1 {
                for x in x0 ... x1 where x + 3 <= x1 {
                    let light = color(x, y).l
                    across += abs(light - color(x + 3, y).l)
                    along += abs(light - color(x, y + 3).l)
                    count += 1
                }
            }
            return min(across, along) / max(1, count)
        }
    }
}

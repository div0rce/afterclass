// Written from Quad's own colors, words, art and notes by apps/web/src/platform/native-quad.test.ts. Do not
// edit: change them there (packages/config/src/palette.ts, apps/web/src/canvas), then run that test with `-u`.

enum QuadArt {
    struct Shade {
        let index: Int
        let rgb: UInt32
        let name: String
    }

    struct Word {
        let rgb: UInt32
        let name: String
    }

    static let palettes: [String: [Shade]] = [
        "default": [
            Shade(index: 0, rgb: 0xFFFFFF, name: "White"),
            Shade(index: 1, rgb: 0x000000, name: "Black"),
            Shade(index: 2, rgb: 0xCC0033, name: "Red"),
            Shade(index: 3, rgb: 0x1D70B8, name: "Blue"),
            Shade(index: 4, rgb: 0x2E8B57, name: "Green"),
            Shade(index: 5, rgb: 0xF4C20D, name: "Yellow"),
            Shade(index: 6, rgb: 0xC9CDD4, name: "Silver"),
            Shade(index: 7, rgb: 0x8B939E, name: "Gray"),
            Shade(index: 8, rgb: 0x4C515A, name: "Slate"),
            Shade(index: 9, rgb: 0x23262B, name: "Charcoal"),
            Shade(index: 10, rgb: 0xFF6B6B, name: "Coral"),
            Shade(index: 11, rgb: 0xA11212, name: "Crimson"),
            Shade(index: 12, rgb: 0x5A1A1A, name: "Maroon"),
            Shade(index: 13, rgb: 0xFF9F45, name: "Orange"),
            Shade(index: 14, rgb: 0xE0670A, name: "Pumpkin"),
            Shade(index: 15, rgb: 0xFFD43B, name: "Gold"),
            Shade(index: 16, rgb: 0xFFF1A8, name: "Cream"),
            Shade(index: 17, rgb: 0xBFE05A, name: "Lime"),
            Shade(index: 18, rgb: 0x0E6B45, name: "Pine"),
            Shade(index: 19, rgb: 0x5BE0C8, name: "Aqua"),
            Shade(index: 20, rgb: 0x19B3C9, name: "Cyan"),
            Shade(index: 21, rgb: 0x2E9BE6, name: "Sky"),
            Shade(index: 22, rgb: 0x1A3FA0, name: "Cobalt"),
            Shade(index: 23, rgb: 0x122A66, name: "Navy"),
            Shade(index: 24, rgb: 0xB79BFF, name: "Lilac"),
            Shade(index: 25, rgb: 0x8A5CF5, name: "Violet"),
            Shade(index: 26, rgb: 0x6B3FD4, name: "Purple"),
            Shade(index: 27, rgb: 0x46217A, name: "Grape"),
            Shade(index: 28, rgb: 0xFF8FC8, name: "Pink"),
            Shade(index: 29, rgb: 0xE0459E, name: "Magenta"),
            Shade(index: 30, rgb: 0x9C5A2A, name: "Brown"),
            Shade(index: 31, rgb: 0xF4C7A1, name: "Sand"),
        ],
    ]

    /// Everyday words for a mixed color, beside the palette's own names.
    static let words: [Word] = [
        Word(rgb: 0xFF0000, name: "Red"),
        Word(rgb: 0xD91A1A, name: "Red"),
        Word(rgb: 0xE8315F, name: "Rose"),
        Word(rgb: 0xFF1F9C, name: "Hot Pink"),
        Word(rgb: 0xFF00FF, name: "Fuchsia"),
        Word(rgb: 0xFFD3DE, name: "Blush"),
        Word(rgb: 0xA9789F, name: "Mauve"),
        Word(rgb: 0x6E1D52, name: "Plum"),
        Word(rgb: 0x4A0F2E, name: "Wine"),
        Word(rgb: 0xA000A0, name: "Purple"),
        Word(rgb: 0x7A1FA0, name: "Purple"),
        Word(rgb: 0xC96BE0, name: "Orchid"),
        Word(rgb: 0xDCD2FF, name: "Lavender"),
        Word(rgb: 0x3B22B8, name: "Indigo"),
        Word(rgb: 0x0000FF, name: "Blue"),
        Word(rgb: 0x2456D6, name: "Blue"),
        Word(rgb: 0x4A6E96, name: "Denim"),
        Word(rgb: 0xA9D3F2, name: "Baby Blue"),
        Word(rgb: 0xDDF3FB, name: "Ice"),
        Word(rgb: 0x0C1030, name: "Midnight"),
        Word(rgb: 0x0F7A80, name: "Teal"),
        Word(rgb: 0x22D3D3, name: "Turquoise"),
        Word(rgb: 0xA6F2C6, name: "Mint"),
        Word(rgb: 0x12B76A, name: "Emerald"),
        Word(rgb: 0x00A000, name: "Green"),
        Word(rgb: 0x3FA535, name: "Green"),
        Word(rgb: 0x2BFF2B, name: "Neon Green"),
        Word(rgb: 0x8CFF1A, name: "Neon Green"),
        Word(rgb: 0x8FD32A, name: "Lime"),
        Word(rgb: 0x14401F, name: "Forest"),
        Word(rgb: 0x5C6B2A, name: "Moss"),
        Word(rgb: 0x8A8420, name: "Olive"),
        Word(rgb: 0x9DB08B, name: "Sage"),
        Word(rgb: 0xFFFF00, name: "Yellow"),
        Word(rgb: 0xFFF76A, name: "Lemon"),
        Word(rgb: 0xC99A1A, name: "Mustard"),
        Word(rgb: 0xF59A86, name: "Salmon"),
        Word(rgb: 0xA63E12, name: "Rust"),
        Word(rgb: 0x4A2A14, name: "Chocolate"),
        Word(rgb: 0xCDAF86, name: "Tan"),
        Word(rgb: 0xEBDFC6, name: "Beige"),
        Word(rgb: 0x8A7460, name: "Taupe"),
        Word(rgb: 0xE4E4E4, name: "Light Gray"),
        Word(rgb: 0xB8B8B8, name: "Silver"),
        Word(rgb: 0x808080, name: "Gray"),
        Word(rgb: 0x505050, name: "Dark Gray"),
        Word(rgb: 0x303030, name: "Charcoal"),
        Word(rgb: 0x121212, name: "Black"),
    ]

    static let events: [String: String] = [
        "power_hour": "Power Hour",
        "finale": "Finale",
        "frenzy": "Frenzy",
        "land_rush": "Land Rush",
        "supply_drop": "Supply Drop",
    ]

    static let powers: [String: String] = [
        "second_wind": "Second Wind",
        "burst": "Burst",
        "shield": "Shield",
    ]

    /// Why the server turned a play down, by its reason.
    static let refusals: [String: String] = [
        "shielded": "That spot is shielded. Nobody can paint there until it drops.",
        "no_powerup": "You don't have that power-up any more.",
        "nothing_to_paint": "Every cell there is shielded. Pick another spot.",
        "full": "Your battery is already full. Save it for later.",
        "overlap": "A shield is already up there.",
        "relock": "That spot was shielded a moment ago. It has to stay open for a while first.",
        "area": "Too much of the canvas is shielded right now. Try again when one drops.",
    ]

    /// What each power-up looks like in the hand.
    static let slots: [String: [String]] = [
        "second_wind": ["......###..", ".....###...", "....###....", "...###.....", "..#######..", ".....###...", "....###....", "...###.....", "..###......", "..#........", "..........."],
        "burst": ["###.###.###", "###.###.###", "###.###.###", "...........", "###.###.###", "###.###.###", "###.###.###", "...........", "###.###.###", "###.###.###", "###.###.###"],
        "shield": [".#########.", ".#########.", ".####.####.", ".####.####.", ".##.....##.", ".####.####.", ".####.####.", "..#######..", "..#######..", "...#####...", ".....#....."],
    ]

    /// The eyedropper; "c" is the color in it.
    static let dropper: [String] = ["..........##...", ".........####..", ".....#..#####..", "....###.####...", ".....###.##....", "......###......", ".....#c###.....", "....#ccc###....", "...#ccc#.#.....", "..#ccc#........", "..#cc#.........", "..###..........", ".c.............", "ccc............", "ccc............"]

    /// The practice round: what each lesson asks for, and what it says once it is done.
    static let practiceVersion = 1
    static let practice: [Quad.Practice.Lesson] = [
        .init(id: "place", title: "Place a pixel", body: "Pick a color, tap a square, then press Place pixel.", done: "That is the whole game: one pixel, placed on purpose."),
        .init(id: "battery", title: "Your battery", body: "Every pixel spends a charge. Place another and watch a pip empty.", done: "Charges come back one at a time, even while you are away. A full battery is a few pixels in a row."),
        .init(id: "powerup", title: "Use a power-up", body: "You were handed a Burst. Tap it to arm it, pick a square, then press the button.", done: "A Burst paints a whole block for one charge. You earn power-ups by placing; nobody can buy one."),
        .init(id: "event", title: "Catch an event", body: "A Frenzy is starting: watch the banner. While it runs, place a pixel. It is free.", done: "Events are for everyone at once and always show on this banner. Free pixels leave your battery alone."),
    ]

    /// Each sound: how high in Hz, when it starts and how long it lasts, in seconds.
    static let notes: [String: [[Double]]] = [
        "place": [[196, 0, 0.05], [784, 0.05, 0.07]],
        "earn": [[660, 0, 0.08], [880, 0.08, 0.08], [1320, 0.16, 0.14]],
        "event": [[440, 0, 0.1], [660, 0.12, 0.1], [440, 0.24, 0.1], [660, 0.36, 0.16]],
    ]
}

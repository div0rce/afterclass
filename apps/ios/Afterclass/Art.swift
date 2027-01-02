// Written from the site's own icons, rooms and words by apps/web/src/platform/native-shell.test.ts. Do not
// edit: change them there (pixels.tsx, rooms.ts, wardrobe.tsx, social.tsx), then run that test with `-u`.

enum Art {
    struct Room {
        let label: String
        let icon: String
        let color: UInt32
        let ink: UInt32
    }

    /// Nine rows of nine cells; "#" is drawn.
    static let sprites: [String: [String]] = [
        "pad": ["...###...", "...#.#...", "...#.#...", "####.####", "#.......#", "####.####", "...#.#...", "...#.#...", "...###..."],
        "ticket": [".........", "#########", "#########", ".###.###.", ".##...##.", ".###.###.", "#########", "#########", "........."],
        "chest": [".#######.", "#########", "#.......#", "#########", "#...#...#", "#..###..#", "#...#...#", "#.......#", "#########"],
        "trophy": [".#######.", "##.###.##", "#..###..#", "##.###.##", ".#.###.#.", "...###...", "....#....", "...###...", "..#####.."],
        "heart": [".........", ".##...##.", "####.####", "#########", "#########", ".#######.", "..#####..", "...###...", "....#...."],
        "banner": ["#########", "#.......#", "#..###..#", "#..###..#", "#.......#", "#.......#", "#...#...#", "#..#.#..#", "###...###"],
        "flag": ["##.......", "#######..", "#########", "#########", "#######..", "##.......", "##.......", "##.......", "##......."],
        "star": ["....#....", "....#....", "...###...", "#########", ".#######.", "..#####..", "..##.##..", ".##...##.", ".#.....#."],
        "mail": [".........", "#########", "##.....##", "#.#...#.#", "#..#.#..#", "#...#...#", "#.......#", "#########", "........."],
        "pencil": ["......##.", ".....####", "....####.", "...####..", "..####...", ".####....", "##.#.....", "###......", "##......."],
        "bell": ["....#....", "...###...", "..#####..", "..#####..", "..#####..", ".#######.", "#########", ".........", "...###..."],
        "gear": ["...###...", ".#.###.#.", ".#######.", "###...###", "###...###", "###...###", ".#######.", ".#.###.#.", "...###..."],
        "shield": ["#########", "#########", "##.###.##", "##.###.##", "#########", ".#######.", ".#######.", "..#####..", "....#...."],
        "person": ["...###...", "..#####..", "..#####..", "...###...", ".........", ".#######.", "#########", "#########", "#########"],
        "crown": [".........", "#...#...#", "#...#...#", "##.###.##", "#########", "#########", "#########", ".........", "#########"],
        "check": [".........", "........#", ".......##", "......##.", "#....##..", "##..##...", ".####....", "..##.....", "........."],
        "plus": [".........", "...###...", "...###...", ".#######.", ".#######.", ".#######.", "...###...", "...###...", "........."],
        "minus": [".........", ".........", ".........", ".#######.", ".#######.", ".#######.", ".........", ".........", "........."],
        "camera": ["...###...", ".#######.", "#########", "###...###", "##.###.##", "##.###.##", "###...###", "#########", ".#######."],
        "cross": [".........", ".##...##.", ".###.###.", "..#####..", "...###...", "..#####..", ".###.###.", ".##...##.", "........."],
        "lock": ["..#####..", ".##...##.", ".#.....#.", ".#.....#.", "#########", "####.####", "###...###", "####.####", "#########"],
        "clock": ["..#####..", ".#.....#.", "#...#...#", "#...#...#", "#...###.#", "#.......#", "#.......#", ".#.....#.", "..#####.."],
        "bolt": [".....###.", "....###..", "...###...", "..######.", ".######..", "...###...", "..###....", ".###.....", ".##......"],
        "eye": [".........", "..#####..", ".#.....#.", "#..###..#", "#..###..#", "#..###..#", ".#.....#.", "..#####..", "........."],
        "eraser": [".....###.", "....#####", "...######", "..######.", ".#.####..", "#...##...", "#...#....", ".#.#.....", "..#......"],
        "bucket": ["...###...", "..#...#..", ".#.....#.", "#########", "#########", ".#######.", ".#######.", "..#####..", "........."],
        "undo": [".........", "..#......", ".##......", "#######..", ".##....#.", "..#.....#", "........#", ".......#.", "...####.."],
        "redo": [".........", "......#..", "......##.", "..#######", ".#....##.", "#.....#..", "#........", ".#.......", "..####..."],
        "mirror": ["....#....", ".#..#..#.", "##..#..##", "###.#.###", "###.#.###", "###.#.###", "##..#..##", ".#..#..#.", "....#...."],
        "flame": ["....#....", "...##....", "...###...", "..####.#.", ".#######.", ".###.###.", "###...###", ".##...##.", "..#####.."],
        "snow": ["....#....", ".#..#..#.", "..#.#.#..", "...###...", "#########", "...###...", "..#.#.#..", ".#..#..#.", "....#...."],
        "corner": ["######...", "######...", "###......", "####.....", "##.###...", "##..###..", ".....###.", "......###", ".......##"],
        "bed": [".........", "##.......", "##.......", "##.###...", "#########", "#########", "#########", "##.....##", "##.....##"],
        "chair": ["##.......", "##.......", "##.......", "##.......", "########.", "########.", "##....##.", "##....##.", "##....##."],
        "home": ["....#....", "...###...", "..#####..", ".#######.", "#########", ".#######.", ".##.#.##.", ".####.##.", ".####.##."],
        "dice": [".#######.", "#########", "##.###.##", "#########", "####.####", "#########", "##.###.##", "#########", ".#######."],
        "up": ["....#....", "...###...", "..#####..", ".#######.", "#########", "...###...", "...###...", "...###...", "...###..."],
        "down": ["...###...", "...###...", "...###...", "...###...", "#########", ".#######.", "..#####..", "...###...", "....#...."],
        "closer": [".........", "#.......#", "##.....##", "###...###", "####.####", "###...###", "##.....##", "#.......#", "........."],
        "wider": [".........", "...#.#...", "..##.##..", ".###.###.", "####.####", ".###.###.", "..##.##..", "...#.#...", "........."],
        "list": [".........", "##.######", "##.######", ".........", "##.######", "##.######", ".........", "##.######", "##.######"],
        "bracket": ["###......", "..#......", "..####...", "..#..#...", "###..####", "..#..#...", "..####...", "..#......", "###......"],
        "calendar": [".#.....#.", "#########", "#########", "#.......#", "#.##.##.#", "#.......#", "#.##.##.#", "#.......#", "#########"],
        "gift": ["..##.##..", "...###...", "#########", "#########", ".........", ".###.###.", ".###.###.", ".###.###.", ".###.###."],
        "pin": ["..#####..", ".#######.", ".##...##.", ".##...##.", ".#######.", "..#####..", "...###...", "....#....", "........."],
    ]

    static let rooms: [String: Room] = [
        "games": Room(label: "Arcade", icon: "pad", color: 0xF7F4EA, ink: 0x0B0D1C),
        "shop": Room(label: "Shop", icon: "ticket", color: 0xFFD635, ink: 0x0B0D1C),
        "locker": Room(label: "Locker", icon: "chest", color: 0x51E9F4, ink: 0x0B0D1C),
        "character": Room(label: "Character", icon: "person", color: 0xFFB3CF, ink: 0x0B0D1C),
        "scores": Room(label: "Scores", icon: "trophy", color: 0x2743FF, ink: 0xFFFFFF),
        "friends": Room(label: "Friends", icon: "heart", color: 0xFF4D8F, ink: 0x0B0D1C),
        "guilds": Room(label: "Crews", icon: "banner", color: 0x0FA697, ink: 0x0B0D1C),
        "events": Room(label: "Events", icon: "flag", color: 0xFF7A1A, ink: 0x0B0D1C),
        "drop": Room(label: "Drop", icon: "gift", color: 0xFF9D4D, ink: 0x0B0D1C),
        "hunt": Room(label: "The Hunt", icon: "pin", color: 0x19C2A0, ink: 0x0B0D1C),
        "daily": Room(label: "Daily", icon: "clock", color: 0x7CF29A, ink: 0x0B0D1C),
        "room": Room(label: "Room", icon: "bed", color: 0xFF8F6B, ink: 0x0B0D1C),
        "household": Room(label: "Home", icon: "home", color: 0x9BE8D8, ink: 0x0B0D1C),
        "feed": Room(label: "Feed", icon: "bolt", color: 0xF7F4EA, ink: 0x0B0D1C),
        "wrapped": Room(label: "Wrapped", icon: "star", color: 0xFFD635, ink: 0x0B0D1C),
        "party": Room(label: "Pregame", icon: "pad", color: 0xB9FF3D, ink: 0x0B0D1C),
        "rps": Room(label: "RPS", icon: "bracket", color: 0xFF5C5C, ink: 0x0B0D1C),
        "squirrels": Room(label: "Squirrels", icon: "pad", color: 0xFFCF40, ink: 0x0B0D1C),
        "bus": Room(label: "Last Bus", icon: "pad", color: 0xFFA629, ink: 0x0B0D1C),
        "exam": Room(label: "Eyes Down", icon: "pencil", color: 0x96F2D3, ink: 0x0B0D1C),
        "sandwich": Room(label: "Fat Sandwich", icon: "pad", color: 0xFFCC00, ink: 0x0B0D1C),
        "list": Room(label: "Not on the List", icon: "lock", color: 0x4FB4F2, ink: 0x0B0D1C),
        "whats-on": Room(label: "What's on", icon: "calendar", color: 0xFFB000, ink: 0x0B0D1C),
        "bracket": Room(label: "Bracket", icon: "bracket", color: 0xFFD635, ink: 0x0B0D1C),
        "blackout": Room(label: "Blackout", icon: "bolt", color: 0xFFC94D, ink: 0x0B0D1C),
        "valentine": Room(label: "Valentine", icon: "heart", color: 0xFF8FB1, ink: 0x0B0D1C),
        "ground": Room(label: "Common Ground", icon: "flame", color: 0xFF8A3C, ink: 0x0B0D1C),
        "passing": Room(label: "Passing", icon: "person", color: 0x9DD1FF, ink: 0x0B0D1C),
        "achievements": Room(label: "Achievements", icon: "shield", color: 0xC77DFF, ink: 0x0B0D1C),
        "invite": Room(label: "Invite", icon: "mail", color: 0xB6F03C, ink: 0x0B0D1C),
        "ambassadors": Room(label: "Ambassadors", icon: "crown", color: 0x3DDC84, ink: 0x0B0D1C),
        "plus": Room(label: "Afterclass+", icon: "plus", color: 0xA98BFF, ink: 0x0B0D1C),
        "store": Room(label: "Store", icon: "ticket", color: 0xFFB35C, ink: 0x0B0D1C),
        "workshop": Room(label: "Workshop", icon: "pencil", color: 0xFF99AA, ink: 0x0B0D1C),
        "market": Room(label: "Market", icon: "chest", color: 0xFFB36B, ink: 0x0B0D1C),
        "schools": Room(label: "Schools", icon: "crown", color: 0x8FA8FF, ink: 0x0B0D1C),
        "notifications": Room(label: "Notifications", icon: "bell", color: 0xF7F4EA, ink: 0x0B0D1C),
        "settings": Room(label: "Settings", icon: "gear", color: 0xF7F4EA, ink: 0x0B0D1C),
        "you": Room(label: "You", icon: "person", color: 0xFFD635, ink: 0x0B0D1C),
        "terms": Room(label: "Terms", icon: "check", color: 0xF7F4EA, ink: 0x0B0D1C),
        "privacy": Room(label: "Privacy", icon: "lock", color: 0xF7F4EA, ink: 0x0B0D1C),
        "policy": Room(label: "Content policy", icon: "shield", color: 0xF7F4EA, ink: 0x0B0D1C),
        "partners": Room(label: "Partners", icon: "flag", color: 0xFFB7A1, ink: 0x0B0D1C),
        "admin": Room(label: "Staff desk", icon: "shield", color: 0xF7F4EA, ink: 0x0B0D1C),
        "deadline": Room(label: "18+", icon: "clock", color: 0xB8C4FF, ink: 0x0B0D1C),
        "account": Room(label: "Sign in", icon: "person", color: 0xFFD635, ink: 0x0B0D1C),
    ]

    /// A key the server speaks and the word a player reads.
    struct Named: Identifiable {
        let key: String
        let label: String
        var id: String { key }
    }

    /// One item's kind.
    static let kinds: [String: String] = [
        "avatar": "Avatar",
        "frame": "Frame",
        "banner": "Banner",
        "title": "Title",
        "collectible": "Collectible",
        "emblem": "Crew emblem",
        "reticle": "Quad reticle",
        "furniture": "Furniture",
        "wall": "Wall piece",
        "floor": "Floor",
        "wallpaper": "Wallpaper",
    ]

    /// The kinds in the order shelves show them.
    static let kindOrder: [Named] = [
        Named(key: "frame", label: "Frames"),
        Named(key: "banner", label: "Banners"),
        Named(key: "title", label: "Titles"),
        Named(key: "reticle", label: "Reticles"),
        Named(key: "emblem", label: "Emblems"),
        Named(key: "collectible", label: "Collectibles"),
        Named(key: "furniture", label: "Furniture"),
        Named(key: "wall", label: "Wall pieces"),
        Named(key: "floor", label: "Floors"),
        Named(key: "wallpaper", label: "Wallpaper"),
    ]

    /// How a thing in the locker was come by.
    static let how: [String: String] = [
        "purchase": "Bought",
        "reward": "Earned",
        "grant": "A gift",
        "creator": "Made by you",
    ]

    /// Kinds that are owned but not worn, and what happens with them instead.
    static let notWorn: [String: String] = [
        "emblem": "A crew flies an emblem. If you lead one, choose it on the crew page.",
        "collectible": "Collectibles are for keeping. Pin them to the board in your room.",
        "furniture": "Furniture goes in your room.",
        "wall": "Wall pieces hang in your room.",
        "floor": "Floors are laid in your room.",
        "wallpaper": "Wallpaper goes up in your room.",
    ]

    /// What stands before a ticket line's memo.
    static let ledger: [String: String] = [
        "shop.purchase": "Bought",
        "shop.refund": "Refund:",
        "creator.sale": "Sold",
        "guild.create": "Started the crew",
        "achievement": "Unlocked",
        "adjustment": "Adjustment:",
    ]

    /// What can be wrong with something reported.
    static let reasons: [Named] = [
        Named(key: "name", label: "Their name"),
        Named(key: "abuse", label: "Harassment or hate"),
        Named(key: "impersonation", label: "Pretending to be someone else"),
        Named(key: "spam", label: "Spam"),
        Named(key: "copyright", label: "Uses someone else's work"),
        Named(key: "other", label: "Something else"),
    ]

    /// A rarity's word and color. One this copy of the app has not heard of reads as common.
    static func rarity(_ key: String) -> (label: String, color: UInt32) {
        switch key {
        case "uncommon": ("Uncommon", 0x3DDC84)
        case "rare": ("Rare", 0x51E9F4)
        case "epic": ("Epic", 0xC77DFF)
        case "legendary": ("Legendary", 0xFFD635)
        default: ("Common", 0xA3A8C8)
        }
    }
}
